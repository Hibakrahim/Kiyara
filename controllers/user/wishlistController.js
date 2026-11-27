const mongoose = require("mongoose");
const { getWishlistItems, addToWishlist, removeFromWishlist } = require("../../services/user/wishlistService");

const loadWishlist = async (req, res) => {
    try {
        const items = await getWishlistItems(req.session.userId);
        res.render("user/wishlist", { title: "Wishlist | KIYARA", items });
    } catch (error) {
        console.error("Load Wishlist Error:", error);
        res.status(500).send("Something went wrong");
    }
};

const addWishlistController = async (req, res) => {
    try {
        const { productId } = req.body;
        if (!mongoose.isValidObjectId(productId)) return res.status(400).json({ success: false, message: "Invalid product" });

        const result = await addToWishlist(req.session.userId, productId);
        res.status(result.success ? 200 : 404).json(result);
    } catch (error) {
        console.error("Add Wishlist Error:", error);
        res.status(500).json({ success: false, message: "Something went wrong" });
    }
};

const removeWishlistController = async (req, res) => {
    try {
        const { productId } = req.params;
        if (!mongoose.isValidObjectId(productId)) return res.status(400).json({ success: false, message: "Invalid product" });

        res.json(await removeFromWishlist(req.session.userId, productId));
    } catch (error) {
        console.error("Remove Wishlist Error:", error);
        res.status(500).json({ success: false, message: "Something went wrong" });
    }
};

module.exports = { loadWishlist, addWishlistController, removeWishlistController };
