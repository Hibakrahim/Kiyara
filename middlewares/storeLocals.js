const Category = require("../models/admin/categoryModel");
const Cart = require("../models/user/cartModel");
const Wishlist = require("../models/user/wishlistModel");

/**
 * Data every storefront page header needs: the category nav, the bag and
 * wishlist counters, and which products are already wishlisted (so the
 * heart icons render correctly). Failures never block the page.
 */
const storeLocals = async (req, res, next) => {
    res.locals.navCategories = [];
    res.locals.cartCount = 0;
    res.locals.wishlistCount = 0;
    res.locals.wishlistIds = [];

    // Only full page renders need this (a POST that re-renders a form page does too).
    if (req.xhr || req.path.startsWith("/admin")) return next();

    try {
        const userId = req.session && req.session.userId;

        const [categories, cart, wishlist] = await Promise.all([
            Category.find({ isListed: true, isDeleted: false })
                .sort({ name: 1 })
                .collation({ locale: "en", strength: 2 })
                .select("name")
                .lean(),
            userId ? Cart.findOne({ user: userId }).select("items").lean() : null,
            userId ? Wishlist.findOne({ user: userId }).select("products").lean() : null,
        ]);

        res.locals.navCategories = categories;
        res.locals.cartCount = cart ? cart.items.reduce((sum, i) => sum + i.quantity, 0) : 0;
        res.locals.wishlistIds = wishlist ? wishlist.products.map((id) => id.toString()) : [];
        res.locals.wishlistCount = res.locals.wishlistIds.length;
    } catch (err) {
        console.error("storeLocals error:", err.message);
    }
    next();
};

module.exports = storeLocals;
