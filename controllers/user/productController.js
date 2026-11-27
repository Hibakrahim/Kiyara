const mongoose = require("mongoose");
const { getListing, getAvailableProduct, getProductAvailability, getRelatedProducts } = require("../../services/user/catalogService");
const { getReviewSummary, getReviews, getUserReview, saveReview } = require("../../services/user/reviewService");
const { getAvailableCoupons } = require("../../services/user/couponService");
const Cart = require("../../models/user/cartModel");
const { buildListingUrl } = require("../../helpers/listing");
const { MAX_QTY_PER_PRODUCT, LOW_STOCK_THRESHOLD } = require("../../config/constants");

const loadProducts = async (req, res) => {
    try {
        const result = await getListing(req.query);

        const current = { ...result.filters, page: result.currentPage };
        const hasActiveFilters = !!(
            result.filters.search ||
            result.filters.category ||
            result.filters.brand ||
            result.filters.minPrice !== "" ||
            result.filters.maxPrice !== ""
        );

        res.render("user/products", {
            title: result.filters.search ? `Search: ${result.filters.search} | KIYARA` : "Shop | KIYARA",
            products: result.products,
            categories: result.categories,
            brands: result.brands,
            filters: result.filters,
            totalProducts: result.totalProducts,
            totalPages: result.totalPages,
            currentPage: result.currentPage,
            hasActiveFilters,
            notice: req.query.notice === "unavailable" ? "That product is no longer available." : null,
            // Helper the view uses to keep search + sort + filter + page in every link.
            url: (overrides) => buildListingUrl(current, overrides),
            clearAllUrl: buildListingUrl({ sort: result.filters.sort }, {}),
        });
    } catch (error) {
        console.error("Load Products Error:", error);
        res.status(500).send("Something went wrong");
    }
};

const loadProductDetails = async (req, res) => {
    try {
        // A blocked / unlisted / deleted product is NOT redirected away: the customer stays on this page
        // and is told clearly that it is unavailable.
        const availability = await getProductAvailability(req.params.productId);
        if (!availability.available) {
            return res.status(availability.state === "NOT_FOUND" ? 404 : 200).render("user/product-unavailable", {
                title: "Product unavailable | KIYARA",
                product: availability.product,
                state: availability.state,
                message: availability.message,
            });
        }

        const product = availability.product;
        const userId = req.session.userId;

        const [summary, reviews, related, coupons, cart, userReview] = await Promise.all([
            getReviewSummary(product._id),
            getReviews(product._id),
            getRelatedProducts(product),
            getAvailableCoupons(product.salePrice),
            userId ? Cart.findOne({ user: userId }).select("items").lean() : null,
            userId ? getUserReview(product._id, userId) : null,
        ]);

        const inCartItem = cart && cart.items.find((i) => i.product.toString() === product._id.toString());

        res.render("user/product-details", {
            title: `${product.name} | KIYARA`,
            product,
            summary,
            reviews,
            related,
            coupons,
            userReview,
            inCartQty: inCartItem ? inCartItem.quantity : 0,
            maxQty: MAX_QTY_PER_PRODUCT,
            lowStock: product.stock > 0 && product.stock <= LOW_STOCK_THRESHOLD,
        });
    } catch (error) {
        console.error("Load Product Details Error:", error);
        res.status(500).send("Something went wrong");
    }
};

// GET /products/:productId/availability - polled by the open product page so a block / stock change shows up in place
const productAvailabilityController = async (req, res) => {
    try {
        const availability = await getProductAvailability(req.params.productId);
        const stock = availability.product ? availability.product.stock : 0;
        res.set("Cache-Control", "no-store");
        res.json({
            available: availability.available,
            state: availability.state,
            message: availability.message,
            stock: availability.available ? stock : 0,
            soldOut: availability.available && stock <= 0,
        });
    } catch (error) {
        console.error("Product Availability Error:", error);
        res.status(500).json({ available: true, message: "" }); // a failed check must never mark a product unavailable
    }
};

const submitReviewController = async (req, res) => {
    try {
        const { productId } = req.params;
        if (!mongoose.isValidObjectId(productId) || !(await getAvailableProduct(productId))) {
            return res.status(404).json({ success: false, code: "UNAVAILABLE", message: "This product is currently unavailable" });
        }

        const result = await saveReview({
            productId,
            userId: req.session.userId,
            rating: req.body.rating,
            comment: req.body.comment,
        });
        res.status(result.success ? 200 : 400).json(result);
    } catch (error) {
        console.error("Submit Review Error:", error);
        res.status(500).json({ success: false, message: "Something went wrong" });
    }
};

module.exports = { loadProducts, loadProductDetails, productAvailabilityController, submitReviewController };
