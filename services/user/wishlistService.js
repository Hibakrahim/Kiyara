const Wishlist = require("../../models/user/wishlistModel");
const Product = require("../../models/admin/productModel");
const { getAvailableProduct } = require("./catalogService");

const getWishlistProductIds = async (userId) => {
    const wishlist = await Wishlist.findOne({ user: userId }).select("products").lean();
    return wishlist ? wishlist.products.map((id) => id.toString()) : [];
};

/**
 * Every product on the wishlist, in the order it was added, each with an availability:
 *   AVAILABLE | OUT_OF_STOCK | UNAVAILABLE (blocked, deleted or its category hidden)
 * Unavailable products stay visible (greyed out, with a message) instead of silently disappearing.
 * Returns [{ product, availability, reason }]
 */
const getWishlistItems = async (userId) => {
    const wishlist = await Wishlist.findOne({ user: userId }).select("products").lean();
    const ids = wishlist ? wishlist.products : [];
    if (!ids.length) return [];

    const found = await Product.find({ _id: { $in: ids } }).populate("category", "name isListed isDeleted").lean();
    const byId = new Map(found.map((p) => [p._id.toString(), p]));

    return ids.map((id) => {
        const product = byId.get(id.toString());
        if (!product) return { product: null, productId: id.toString(), availability: "UNAVAILABLE", reason: "REMOVED" };

        let reason = null;
        if (product.isDeleted) reason = "REMOVED";
        else if (!product.isListed) reason = "BLOCKED";
        else if (!product.category || !product.category.isListed || product.category.isDeleted) reason = "CATEGORY_UNAVAILABLE";

        const availability = reason ? "UNAVAILABLE" : product.stock <= 0 ? "OUT_OF_STOCK" : "AVAILABLE";
        return { product, productId: id.toString(), availability, reason };
    });
};

/** Idempotent add: adding a product that is already there is not an error. */
const addToWishlist = async (userId, productId) => {
    const product = await getAvailableProduct(productId);
    if (!product) {
        return { success: false, code: "UNAVAILABLE", message: "This product is currently unavailable" };
    }

    await Wishlist.updateOne({ user: userId }, { $addToSet: { products: product._id } }, { upsert: true });
    return { success: true, inWishlist: true, message: "Added to wishlist", count: (await getWishlistProductIds(userId)).length };
};

const removeFromWishlist = async (userId, productId) => {
    await Wishlist.updateOne({ user: userId }, { $pull: { products: productId } });
    return { success: true, inWishlist: false, message: "Removed from wishlist", count: (await getWishlistProductIds(userId)).length };
};

module.exports = { getWishlistProductIds, getWishlistItems, addToWishlist, removeFromWishlist };
