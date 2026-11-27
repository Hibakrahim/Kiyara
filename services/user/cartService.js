const Cart = require("../../models/user/cartModel");
const Wishlist = require("../../models/user/wishlistModel");
const Product = require("../../models/admin/productModel");
const { getAvailableProduct } = require("./catalogService");
const { parseQuantity } = require("../../helpers/quantity");
const { MAX_QTY_PER_PRODUCT } = require("../../config/constants");

const UNAVAILABLE = {
    success: false,
    code: "UNAVAILABLE",
    message: "This product is currently unavailable",
    // No redirect: the page the customer is on shows the unavailable message in place.
};

const maxAllowed = (stock) => Math.max(0, Math.min(stock, MAX_QTY_PER_PRODUCT));

const roundMoney = (n) => Math.round(n * 100) / 100;

/**
 * Builds the cart as the page needs it: every line gets a status so the
 * UI can disable unavailable / out-of-stock items and block checkout.
 *   OK            can be bought
 *   UNAVAILABLE   product blocked/unlisted/deleted (or its category is)
 *   OUT_OF_STOCK  stock is 0
 *   LOW_STOCK     in cart quantity is more than current stock
 *   OVER_LIMIT    in cart quantity is more than the per-product maximum
 * Unavailable lines keep the product's name and image (reason = BLOCKED / REMOVED / CATEGORY_UNAVAILABLE)
 * so the bag can say clearly WHICH item is the problem.
 */
const getCartView = async (userId) => {
    const cart = await Cart.findOne({ user: userId }).lean();
    const rawItems = cart ? cart.items : [];

    const products = await Product.find({ _id: { $in: rawItems.map((i) => i.product) } })
        .populate("category", "name isListed isDeleted")
        .lean();
    const byId = new Map(products.map((p) => [p._id.toString(), p]));

    let subtotal = 0;
    let mrpTotal = 0;
    let itemCount = 0;
    let hasIssues = false;

    const items = rawItems.map((item) => {
        const product = byId.get(item.product.toString()) || null;

        const visible =
            product &&
            !product.isDeleted &&
            product.isListed &&
            product.category &&
            product.category.isListed &&
            !product.category.isDeleted;

        let status = "OK";
        let reason = null;
        if (!visible) {
            status = "UNAVAILABLE";
            if (!product || product.isDeleted) reason = "REMOVED";
            else if (!product.isListed) reason = "BLOCKED";
            else reason = "CATEGORY_UNAVAILABLE";
        } else if (product.stock <= 0) status = "OUT_OF_STOCK";
        else if (item.quantity > product.stock) status = "LOW_STOCK";
        else if (item.quantity > MAX_QTY_PER_PRODUCT) status = "OVER_LIMIT";

        const unitPrice = visible ? product.salePrice : 0;
        const lineTotal = roundMoney(unitPrice * item.quantity);

        if (status === "OK") {
            subtotal += lineTotal;
            mrpTotal += product.price * item.quantity;
            itemCount += item.quantity;
        } else {
            hasIssues = true;
        }

        return {
            productId: item.product.toString(),
            quantity: item.quantity,
            status,
            product: visible ? product : null,
            // what to show for a line that can no longer be bought
            display: product ? { name: product.name, image: product.images[0] || "" } : null,
            reason,
            unitPrice,
            lineTotal,
            maxQty: visible ? maxAllowed(product.stock) : 0,
        };
    });

    return {
        items,
        itemCount,
        subtotal: roundMoney(subtotal),
        savings: roundMoney(mrpTotal - subtotal),
        hasIssues,
        canCheckout: items.length > 0 && !hasIssues,
    };
};

/** Compact JSON the cart page uses to update itself without reloading. */
const toClientSummary = (view) => ({
    itemCount: view.itemCount,
    subtotal: view.subtotal,
    savings: view.savings,
    hasIssues: view.hasIssues,
    canCheckout: view.canCheckout,
    items: view.items.map((i) => ({
        productId: i.productId,
        quantity: i.quantity,
        lineTotal: i.lineTotal,
        status: i.status,
        reason: i.reason,
        maxQty: i.maxQty,
    })),
});

const getCartCount = async (userId) => {
    const cart = await Cart.findOne({ user: userId }).select("items").lean();
    return cart ? cart.items.reduce((sum, i) => sum + i.quantity, 0) : 0;
};

/**
 * Validates a wanted total quantity against stock and the per-product cap.
 * Returns null when OK, or an error response.
 */
const checkQuantity = (product, wantedTotal, alreadyInCart) => {
    if (product.stock <= 0) {
        return { success: false, code: "OUT_OF_STOCK", message: "Sorry, this product is out of stock" };
    }
    if (wantedTotal > MAX_QTY_PER_PRODUCT) {
        return {
            success: false,
            code: "MAX_LIMIT",
            message:
                alreadyInCart >= MAX_QTY_PER_PRODUCT
                    ? `You already have the maximum of ${MAX_QTY_PER_PRODUCT} units of this product in your cart`
                    : `You can buy at most ${MAX_QTY_PER_PRODUCT} units of a product per order`,
        };
    }
    if (wantedTotal > product.stock) {
        return {
            success: false,
            code: "INSUFFICIENT_STOCK",
            message: `Only ${product.stock} unit${product.stock === 1 ? "" : "s"} left in stock`,
        };
    }
    return null;
};

const addToCart = async (userId, productId, quantity = 1) => {
    const parsed = parseQuantity(quantity, { min: 1, max: MAX_QTY_PER_PRODUCT });
    if (!parsed.ok) return { success: false, code: "BAD_QUANTITY", message: parsed.message };
    const qty = parsed.value;

    // Blocked / unlisted / deleted products can never be added.
    const product = await getAvailableProduct(productId);
    if (!product) return UNAVAILABLE;

    let cart = await Cart.findOne({ user: userId });
    if (!cart) cart = new Cart({ user: userId, items: [] });

    const existing = cart.items.find((i) => i.product.toString() === product._id.toString());
    const current = existing ? existing.quantity : 0;

    const problem = checkQuantity(product, current + qty, current);
    if (problem) return { ...problem, cartCount: await getCartCount(userId) };

    if (existing) existing.quantity = current + qty; // already in cart -> just increase
    else cart.items.push({ product: product._id, quantity: qty });
    await cart.save();

    // A product that moves to the cart leaves the wishlist.
    const wishlist = await Wishlist.findOneAndUpdate(
        { user: userId },
        { $pull: { products: product._id } },
        { new: true }
    ).select("products").lean();

    return {
        success: true,
        message: existing ? "Quantity updated in your cart" : "Added to your cart",
        quantity: existing ? existing.quantity : qty,
        cartCount: await getCartCount(userId),
        wishlistCount: wishlist ? wishlist.products.length : 0,
    };
};

/** action: "inc" | "dec" */
const changeQuantity = async (userId, productId, action) => {
    const cart = await Cart.findOne({ user: userId });
    const item = cart && cart.items.find((i) => i.product.toString() === String(productId));
    if (!item) return { success: false, code: "NOT_IN_CART", message: "This item is not in your cart" };

    if (action === "dec") {
        if (item.quantity <= 1) {
            return { success: false, code: "MIN_LIMIT", message: "Minimum quantity is 1. Use remove to delete the item." };
        }
        item.quantity -= 1;
    } else if (action === "inc") {
        const product = await getAvailableProduct(productId);
        // Inside the cart we stay on the cart (the row shows "unavailable") instead of redirecting away.
        if (!product) return { ...UNAVAILABLE, redirect: undefined };

        const problem = checkQuantity(product, item.quantity + 1, item.quantity);
        if (problem) return problem;
        item.quantity += 1;
    } else {
        return { success: false, code: "BAD_ACTION", message: "Invalid action" };
    }

    await cart.save();
    return { success: true, cart: toClientSummary(await getCartView(userId)), cartCount: await getCartCount(userId) };
};

const removeFromCart = async (userId, productId) => {
    const result = await Cart.updateOne({ user: userId }, { $pull: { items: { product: productId } } });
    if (!result.modifiedCount) return { success: false, message: "This item is not in your cart" };
    return { success: true, message: "Item removed", cart: toClientSummary(await getCartView(userId)), cartCount: await getCartCount(userId) };
};

/** Used by the checkout route: refuses when anything in the cart is not buyable. */
const validateForCheckout = async (userId) => {
    const view = await getCartView(userId);

    if (view.items.length === 0) return { ok: false, message: "Your cart is empty", view };

    if (view.hasIssues) {
        const unavailable = view.items.filter((i) => i.status !== "OK").length;
        return {
            ok: false,
            message: `${unavailable} item${unavailable === 1 ? " is" : "s are"} unavailable, out of stock or over the allowed quantity. Remove or adjust ${unavailable === 1 ? "it" : "them"} to continue.`,
            view,
        };
    }
    return { ok: true, view };
};

module.exports = {
    getCartView,
    getCartCount,
    addToCart,
    changeQuantity,
    removeFromCart,
    validateForCheckout,
};
