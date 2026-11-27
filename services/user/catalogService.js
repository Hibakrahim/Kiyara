const mongoose = require("mongoose");
const Product = require("../../models/admin/productModel");
const Category = require("../../models/admin/categoryModel");
const escapeRegex = require("../../utils/escapeRegex");
const { STORE_PAGE_SIZE } = require("../../config/constants");

const SORT_OPTIONS = {
    newest: { createdAt: -1, _id: 1 },
    price_asc: { salePrice: 1, _id: 1 },
    price_desc: { salePrice: -1, _id: 1 },
    name_asc: { name: 1, _id: 1 },
    name_desc: { name: -1, _id: 1 },
};

/** Categories a customer is allowed to see (listed + not deleted). */
const getVisibleCategories = async () =>
    Category.find({ isListed: true, isDeleted: false })
        .sort({ name: 1 })
        .collation({ locale: "en", strength: 2 })
        .select("name")
        .lean();

/**
 * The single rule for "can a customer see/buy this product?":
 * not deleted, listed, and its category is listed and not deleted.
 * Returns the product (with category populated) or null.
 */
const getAvailableProduct = async (productId) => {
    if (!mongoose.isValidObjectId(productId)) return null;

    const product = await Product.findOne({ _id: productId, isDeleted: false, isListed: true })
        .populate("category", "name isListed isDeleted")
        .lean();

    if (!product || !product.category || !product.category.isListed || product.category.isDeleted) return null;
    return product;
};

const UNAVAILABLE_MESSAGES = {
    BLOCKED: "This product is currently unavailable. It has been blocked by the store.",
    CATEGORY_UNAVAILABLE: "This product is currently unavailable.",
    REMOVED: "This product is no longer available.",
    NOT_FOUND: "This product could not be found.",
};

/**
 * Same rule as getAvailableProduct, but says WHY a product cannot be bought, so pages can show a
 * clear message in place instead of bouncing the customer to another page.
 *   AVAILABLE | BLOCKED | CATEGORY_UNAVAILABLE | REMOVED | NOT_FOUND
 * `product` is returned (for the name / image) for every state except NOT_FOUND.
 */
const getProductAvailability = async (productId) => {
    if (!mongoose.isValidObjectId(productId)) return { state: "NOT_FOUND", available: false, product: null, message: UNAVAILABLE_MESSAGES.NOT_FOUND };

    const product = await Product.findById(productId).populate("category", "name isListed isDeleted").lean();
    if (!product) return { state: "NOT_FOUND", available: false, product: null, message: UNAVAILABLE_MESSAGES.NOT_FOUND };

    let state = "AVAILABLE";
    if (product.isDeleted) state = "REMOVED";
    else if (!product.isListed) state = "BLOCKED";
    else if (!product.category || !product.category.isListed || product.category.isDeleted) state = "CATEGORY_UNAVAILABLE";

    return { state, available: state === "AVAILABLE", product, message: state === "AVAILABLE" ? "" : UNAVAILABLE_MESSAGES[state] };
};

/**
 * Product listing: search + category + price range + brand + sort +
 * pagination, all combined and all done in MongoDB.
 */
const getListing = async (rawFilters = {}) => {
    const visibleCategories = await getVisibleCategories();
    const visibleCategoryIds = visibleCategories.map((c) => c._id);

    // ----- sanitise incoming filters -----
    const search = String(rawFilters.search || "").trim().slice(0, 80);
    const brand = String(rawFilters.brand || "").trim().slice(0, 50);
    const sort = SORT_OPTIONS[rawFilters.sort] ? rawFilters.sort : "newest";

    const category =
        mongoose.isValidObjectId(rawFilters.category) &&
        visibleCategoryIds.some((id) => id.toString() === String(rawFilters.category))
            ? String(rawFilters.category)
            : "";

    const toPrice = (v) => {
        if (v === undefined || v === null || String(v).trim() === "") return null;
        const n = Number(v);
        return Number.isFinite(n) && n >= 0 ? n : null;
    };
    let minPrice = toPrice(rawFilters.minPrice);
    let maxPrice = toPrice(rawFilters.maxPrice);
    if (minPrice !== null && maxPrice !== null && minPrice > maxPrice) [minPrice, maxPrice] = [maxPrice, minPrice];

    // ----- build the query -----
    const and = [
        { isDeleted: false },
        { isListed: true },
        { category: { $in: visibleCategoryIds } }, // hides products of unlisted/deleted categories
    ];

    if (category) and.push({ category: new mongoose.Types.ObjectId(category) });

    if (search) {
        const rx = new RegExp(escapeRegex(search), "i");
        // Searching also matches category names ("rings" finds every product in Rings).
        const matchedCategoryIds = visibleCategories.filter((c) => rx.test(c.name)).map((c) => c._id);
        and.push({
            $or: [
                { name: rx },
                { brand: rx },
                { description: rx },
                { category: { $in: matchedCategoryIds } },
            ],
        });
    }

    if (brand) and.push({ brand: new RegExp(`^${escapeRegex(brand)}$`, "i") });

    if (minPrice !== null || maxPrice !== null) {
        const range = {};
        if (minPrice !== null) range.$gte = minPrice;
        if (maxPrice !== null) range.$lte = maxPrice;
        and.push({ salePrice: range });
    }

    const query = { $and: and };

    // ----- pagination -----
    const limit = STORE_PAGE_SIZE;
    const totalProducts = await Product.countDocuments(query);
    const totalPages = Math.max(1, Math.ceil(totalProducts / limit));
    const currentPage = Math.min(Math.max(1, parseInt(rawFilters.page, 10) || 1), totalPages);

    const products = await Product.find(query)
        .populate("category", "name")
        .sort(SORT_OPTIONS[sort])
        .collation({ locale: "en", strength: 2 }) // A-Z / Z-A ignore letter case
        .skip((currentPage - 1) * limit)
        .limit(limit)
        .lean();

    // Brands available for the filter dropdown (only from visible products).
    const brands = (
        await Product.distinct("brand", {
            isDeleted: false,
            isListed: true,
            category: { $in: visibleCategoryIds },
        })
    )
        .filter(Boolean)
        .sort((a, b) => a.localeCompare(b));

    return {
        products,
        totalProducts,
        totalPages,
        currentPage,
        categories: visibleCategories,
        brands,
        filters: {
            search,
            category,
            brand,
            sort,
            minPrice: minPrice === null ? "" : minPrice,
            maxPrice: maxPrice === null ? "" : maxPrice,
        },
    };
};

/** Related products: same category first, topped up from the rest of the store. */
const getRelatedProducts = async (product, limit = 4) => {
    const visibleCategoryIds = (await getVisibleCategories()).map((c) => c._id);
    const base = {
        isDeleted: false,
        isListed: true,
        category: { $in: visibleCategoryIds },
        _id: { $ne: product._id },
    };

    let related = await Product.find({ ...base, category: product.category._id })
        .populate("category", "name")
        .sort({ createdAt: -1 })
        .limit(limit)
        .lean();

    if (related.length < limit) {
        const excludeIds = [product._id, ...related.map((p) => p._id)];
        const filler = await Product.find({ ...base, _id: { $nin: excludeIds } })
            .populate("category", "name")
            .sort({ createdAt: -1 })
            .limit(limit - related.length)
            .lean();
        related = related.concat(filler);
    }
    return related;
};

module.exports = {
    SORT_OPTIONS,
    getVisibleCategories,
    getAvailableProduct,
    getProductAvailability,
    UNAVAILABLE_MESSAGES,
    getListing,
    getRelatedProducts,
};
