const mongoose = require("mongoose");
const Order = require("../../models/user/orderModel");
const Counter = require("../../models/user/counterModel");
const Cart = require("../../models/user/cartModel");
const User = require("../../models/user/userModel");
const Address = require("../../models/user/addressModel");
const Product = require("../../models/admin/productModel");
const { validateForCheckout } = require("./cartService");
const { calculatePricing, allocateCoupon } = require("./pricingService");
const { priceCheckout } = require("./checkoutService");
const { getBalance, creditWallet } = require("./walletService");
const escapeRegex = require("../../utils/escapeRegex");
const { validatePinCode } = require("../../helpers/pinCode");
const { parseQuantity } = require("../../helpers/quantity");
const { planCancel, planReturnRequest, qtyState } = require("../../helpers/orderItems");
const { CUSTOMER_CANCELLABLE } = require("../../config/orderStatus");
const {
    ORDER_ID_PREFIX,
    MAX_QTY_PER_PRODUCT,
    ORDERS_PAGE_SIZE,
    CANCEL_REASON_MAX,
    RETURN_REASON_MAX,
    RETURN_REASON_MIN,
} = require("../../config/constants");

const ORDER_ID_PATTERN = new RegExp(`^${ORDER_ID_PREFIX}-\\d{6,}$`);

// ---------- helpers ----------

/** KIY-000001, KIY-000002 ... generated from an atomic counter, so it is unique and consistent. */
const generateOrderId = async () => {
    const counter = await Counter.findOneAndUpdate({ _id: "order" }, { $inc: { seq: 1 } }, { new: true, upsert: true });
    return `${ORDER_ID_PREFIX}-${String(counter.seq).padStart(6, "0")}`;
};

/** Puts units back on the shelf. items: [{ product, quantity }] - only ever called with quantities a planner validated. */
const restockItems = async (items) => {
    const valid = items.filter((i) => Number.isInteger(i.quantity) && i.quantity > 0);
    if (!valid.length) return;
    await Product.bulkWrite(
        valid.map((i) => ({ updateOne: { filter: { _id: i.product }, update: { $inc: { stock: i.quantity } } } }))
    );
};

const MAX_ATTEMPTS = 3;

/**
 * Loads the order, lets a pure planner (helpers/orderItems.js) decide what to change, and saves that with an
 * optimistic version check: the write only succeeds if nobody else changed the order in the meantime, otherwise
 * it re-reads and re-plans. So two simultaneous cancel / return / approve requests can never both succeed on
 * the same units, and stock is restored exactly once per change.
 *
 * Resolves { success: true, plan } | { success: false, message, notFound? }
 */
const updateOrderWithPlan = async (filter, planFn) => {
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
        const order = await Order.findOne(filter).lean();
        if (!order) return { success: false, notFound: true, message: "Order not found" };

        const plan = planFn(order);
        if (!plan.ok) return { success: false, message: plan.message };

        const version = order.__v === undefined ? { $exists: false } : order.__v;
        const result = await Order.updateOne({ _id: order._id, __v: version }, { $set: plan.set, $inc: { __v: 1 } });

        if (result.modifiedCount === 1) {
            try {
                await restockItems(plan.restock || []);
            } catch (error) {
                // The order change is already saved; never fail the request over it, but make the problem visible.
                console.error(`STOCK RESTORE FAILED for order ${order.orderId}:`, JSON.stringify(plan.restock), error.message);
            }

            // Money goes back to the wallet exactly once: the optimistic save above succeeded only for this request,
            // and the transaction key is unique per cancellation / return.
            if (plan.refund) {
                try {
                    await creditWallet(order.user, plan.refund.amount, {
                        reason: plan.refund.reason,
                        orderId: order.orderId,
                        key: plan.refund.key,
                        description:
                            plan.refund.reason === "RETURN_APPROVED"
                                ? `Refund for returned item(s) - order ${order.orderId}`
                                : `Refund for cancelled item(s) - order ${order.orderId}`,
                    });
                } catch (error) {
                    console.error(`WALLET REFUND FAILED for order ${order.orderId}:`, JSON.stringify(plan.refund), error.message);
                }
            }
            return { success: true, plan, orderId: order.orderId };
        }
    }
    return { success: false, message: "This order was just updated. Please reload and try again." };
};

const cleanReason = (value, max) => String(value || "").trim().replace(/\s+/g, " ").slice(0, max);

// ---------- placing an order ----------

const PAYMENT_METHODS = ["COD", "RAZORPAY", "PAYPAL", "WALLET"];

/**
 * Takes the stock for every line. Each decrement only succeeds if enough stock is still there,
 * so two customers can never buy the last unit twice. Either every line is reserved or none is.
 * lines: [{ product, name, quantity }]
 */
const reserveStock = async (lines) => {
    const reserved = [];
    for (const line of lines) {
        const result = await Product.updateOne(
            { _id: line.product, isDeleted: false, isListed: true, stock: { $gte: line.quantity } },
            { $inc: { stock: -line.quantity } }
        );
        if (!result.modifiedCount) {
            await restockItems(reserved);
            return { ok: false, message: `Sorry, "${line.name}" just went out of stock or has less stock than requested. Please review your bag.` };
        }
        reserved.push({ product: line.product, quantity: line.quantity });
    }
    return { ok: true, reserved };
};

const placeOrder = async (userId, { addressId, paymentMethod, couponCode }) => {
    if (!PAYMENT_METHODS.includes(paymentMethod)) {
        return { success: false, message: "Please choose a payment method" };
    }
    if (!mongoose.isValidObjectId(addressId)) {
        return { success: false, message: "Please select a delivery address" };
    }

    const address = await Address.findOne({ _id: addressId, userId }).lean();
    if (!address) return { success: false, message: "Please select a delivery address" };

    // Addresses saved before the stricter pin code rules must be corrected before they can receive an order.
    const pinIssue = validatePinCode(address.pinCode, { state: address.state, country: address.country });
    if (pinIssue) return { success: false, message: `${pinIssue}. Please edit this address before placing the order.` };

    // Re-validate the bag on the server: blocked / unlisted / out-of-stock items stop the order.
    const check = await validateForCheckout(userId);
    if (!check.ok) return { success: false, message: check.message, cartIssue: true };

    const user = await User.findById(userId).lean();
    if (!user) return { success: false, message: "Please log in again" };

    // Last quantity check before any stock is touched (the bag was validated above; this guards the order itself).
    for (const i of check.view.items) {
        const q = parseQuantity(i.quantity, { min: 1, max: Math.min(i.product.stock, MAX_QTY_PER_PRODUCT), label: `Quantity of "${i.product.name}"` });
        if (!q.ok) return { success: false, message: q.message, cartIssue: true };
    }

    // Price the bag on the server (offers are already in salePrice) and re-check the coupon: the customer can
    // never place an order with a coupon that stopped being valid after it was applied.
    const priced = await priceCheckout(userId, check.view.items, couponCode);
    if (couponCode && !priced.coupon) {
        return { success: false, message: priced.couponError || "The coupon could not be applied", couponInvalid: true };
    }
    const pricing = priced.pricing;

    if (paymentMethod === "WALLET") {
        const balance = await getBalance(userId);
        if (balance < pricing.total) {
            return { success: false, message: `Your wallet balance ($${balance.toFixed(2)}) is not enough for this order ($${pricing.total.toFixed(2)}). Choose another payment method.` };
        }
    }

    const lines = check.view.items.map((i) => ({
        product: i.product._id,
        category: (i.product.category && i.product.category._id) || null,
        name: i.product.name,
        image: i.product.images[0] || "",
        brand: i.product.brand || "",
        mrp: i.product.price,
        price: i.product.salePrice,
        discountPercent: i.product.discountPercent || 0,
        quantity: i.quantity,
    }));

    // Each line carries its fair share of the coupon, so a partial cancel or return refunds only what was paid.
    const shares = allocateCoupon(lines, pricing.couponDiscount);
    lines.forEach((line, idx) => (line.couponDiscount = shares[idx]));

    const reservation = await reserveStock(lines);
    if (!reservation.ok) return { success: false, message: reservation.message, cartIssue: true };

    try {
        const online = paymentMethod !== "COD";
        const order = await Order.create({
            orderId: await generateOrderId(),
            user: userId,
            customerName: `${user.firstName} ${user.lastName || ""}`.trim(),
            customerEmail: user.email,
            customerPhone: user.phone || "",
            items: lines,
            address: {
                name: `${address.firstName} ${address.lastName}`.trim(),
                phone: address.phone,
                addressLine1: address.addressLine1,
                addressLine2: address.addressLine2,
                city: address.city,
                state: address.state,
                pinCode: address.pinCode,
                country: address.country,
            },
            paymentMethod,
            paymentStatus: "PENDING", // becomes PAID when the gateway / wallet confirms (COD: when delivered)
            stockReserved: true,
            couponCode: priced.coupon ? priced.coupon.code : "",
            ...pricing,
        });

        // The bag is emptied now: the order holds the stock. If an online payment fails, the customer retries
        // from the order (see paymentService.retryPayment) instead of rebuilding the bag.
        await Cart.updateOne({ user: userId }, { $set: { items: [] } });
        return { success: true, order, online };
    } catch (error) {
        await restockItems(reservation.reserved); // never leave stock locked for an order that was not saved
        throw error;
    }
};

// ---------- customer: reading ----------

const getUserOrders = async (userId, { search = "", page = 1 }) => {
    const query = { user: userId };
    const term = String(search || "").trim().slice(0, 60);
    if (term) {
        const rx = new RegExp(escapeRegex(term), "i");
        query.$or = [{ orderId: rx }, { "items.name": rx }];
    }

    const total = await Order.countDocuments(query);
    const totalPages = Math.max(1, Math.ceil(total / ORDERS_PAGE_SIZE));
    const currentPage = Math.min(Math.max(1, parseInt(page, 10) || 1), totalPages);

    const orders = await Order.find(query)
        .sort({ createdAt: -1, _id: -1 })
        .skip((currentPage - 1) * ORDERS_PAGE_SIZE)
        .limit(ORDERS_PAGE_SIZE)
        .lean();

    return { orders, total, totalPages, currentPage, search: term };
};

const getUserOrder = async (userId, orderId) => {
    if (!ORDER_ID_PATTERN.test(String(orderId))) return null;
    return Order.findOne({ orderId, user: userId }).lean();
};

// ---------- customer: cancel / return ----------

const fromResult = (result, successMessage) =>
    result.success
        ? { success: true, message: successMessage || result.plan.message }
        : { success: false, message: result.message };

/** Cancels every unit that is still cancellable in the order. */
const cancelOrder = async (userId, orderId, reason) => {
    if (!ORDER_ID_PATTERN.test(String(orderId))) return { success: false, message: "Order not found" };
    const text = cleanReason(reason, CANCEL_REASON_MAX); // optional

    const result = await updateOrderWithPlan({ orderId, user: userId }, (order) =>
        planCancel(order, null, text, { allowedStatuses: CUSTOMER_CANCELLABLE })
    );
    return fromResult(result, "Order cancelled");
};

/** Cancels `quantity` units of one item (all its remaining units when quantity is left out). */
const cancelOrderItem = async (userId, orderId, itemId, quantity, reason) => {
    if (!ORDER_ID_PATTERN.test(String(orderId)) || !mongoose.isValidObjectId(itemId)) {
        return { success: false, message: "Order not found" };
    }
    const text = cleanReason(reason, CANCEL_REASON_MAX); // optional

    let wanted = null;
    if (quantity !== undefined && quantity !== null && quantity !== "") {
        const q = parseQuantity(quantity, { min: 1 });
        if (!q.ok) return { success: false, message: q.message };
        wanted = q.value;
    }

    const result = await updateOrderWithPlan({ orderId, user: userId }, (order) => {
        const item = order.items.find((i) => String(i._id) === String(itemId));
        const qty = wanted === null && item ? qtyState(item).cancellable : wanted;
        return planCancel(order, [{ itemId, quantity: qty }], text, { allowedStatuses: CUSTOMER_CANCELLABLE });
    });

    if (!result.success) return fromResult(result);
    return {
        success: true,
        message: result.plan.fullyCancelled ? `${result.plan.message} - nothing is left in this order` : result.plan.message,
    };
};

/**
 * Requests a return for `quantity` units of one item, or - when itemId is null - for every unit that can
 * still be returned. The admin then approves or rejects each request.
 */
const requestReturn = async (userId, orderId, { itemId = null, quantity, reason }) => {
    if (!ORDER_ID_PATTERN.test(String(orderId))) return { success: false, message: "Order not found" };

    const text = cleanReason(reason, RETURN_REASON_MAX);
    if (text.length < RETURN_REASON_MIN) {
        return { success: false, message: `Please tell us why you are returning this (at least ${RETURN_REASON_MIN} characters)` };
    }

    let selections = null; // whole order
    if (itemId !== null) {
        if (!mongoose.isValidObjectId(itemId)) return { success: false, message: "Item not found in this order" };
        const q = parseQuantity(quantity, { min: 1 });
        if (!q.ok) return { success: false, message: q.message };
        selections = [{ itemId, quantity: q.value }];
    }

    const result = await updateOrderWithPlan({ orderId, user: userId }, (order) =>
        planReturnRequest(order, selections, text, { idGen: () => new mongoose.Types.ObjectId() })
    );
    return fromResult(result);
};

module.exports = {
    ORDER_ID_PATTERN,
    PAYMENT_METHODS,
    reserveStock,
    placeOrder,
    getUserOrders,
    getUserOrder,
    cancelOrder,
    cancelOrderItem,
    requestReturn,
    restockItems,
    updateOrderWithPlan,
};
