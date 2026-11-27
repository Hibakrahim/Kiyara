const mongoose = require("mongoose");
const {
    getCartView,
    addToCart,
    changeQuantity,
    removeFromCart,
} = require("../../services/user/cartService");
const { MAX_QTY_PER_PRODUCT } = require("../../config/constants");

const badId = (res) => res.status(400).json({ success: false, message: "Invalid product" });

const loadCart = async (req, res) => {
    try {
        const cart = await getCartView(req.session.userId);
        res.render("user/cart", {
            title: "Your Bag | KIYARA",
            cart,
            maxQty: MAX_QTY_PER_PRODUCT,
            notice: req.query.notice || null,
        });
    } catch (error) {
        console.error("Load Cart Error:", error);
        res.status(500).send("Something went wrong");
    }
};

const addToCartController = async (req, res) => {
    try {
        const { productId, quantity } = req.body;
        if (!mongoose.isValidObjectId(productId)) return badId(res);

        const result = await addToCart(req.session.userId, productId, quantity || 1);
        res.status(result.success ? 200 : result.code === "UNAVAILABLE" ? 404 : 400).json(result);
    } catch (error) {
        console.error("Add To Cart Error:", error);
        res.status(500).json({ success: false, message: "Something went wrong" });
    }
};

const updateQuantityController = async (req, res) => {
    try {
        const { productId } = req.params;
        const { action } = req.body;
        if (!mongoose.isValidObjectId(productId)) return badId(res);

        const result = await changeQuantity(req.session.userId, productId, action);
        res.status(result.success ? 200 : 400).json(result);
    } catch (error) {
        console.error("Update Quantity Error:", error);
        res.status(500).json({ success: false, message: "Something went wrong" });
    }
};

const removeFromCartController = async (req, res) => {
    try {
        const { productId } = req.params;
        if (!mongoose.isValidObjectId(productId)) return badId(res);

        const result = await removeFromCart(req.session.userId, productId);
        res.status(result.success ? 200 : 404).json(result);
    } catch (error) {
        console.error("Remove From Cart Error:", error);
        res.status(500).json({ success: false, message: "Something went wrong" });
    }
};

module.exports = {
    loadCart,
    addToCartController,
    updateQuantityController,
    removeFromCartController,
};
