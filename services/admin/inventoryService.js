const mongoose = require("mongoose");
const Product = require("../../models/admin/productModel");
const escapeRegex = require("../../utils/escapeRegex");
const { LOW_STOCK_THRESHOLD } = require("../../config/constants");

const SORTS = {
    stock_asc: { stock: 1, _id: 1 },
    stock_desc: { stock: -1, _id: 1 },
    name_asc: { name: 1, _id: 1 },
    updated_desc: { updatedAt: -1, _id: -1 },
};

/** Stock overview of every non-deleted product, with search, stock filter, sort and pagination. */
const getInventory = async ({ search = "", stock = "", sort = "stock_asc", page = 1, limit = 8 }) => {
    const query = { isDeleted: false };

    const term = String(search || "").trim().slice(0, 60);
    if (term) {
        const rx = new RegExp(escapeRegex(term), "i");
        query.$or = [{ name: rx }, { brand: rx }];
    }

    if (stock === "out") query.stock = 0;
    else if (stock === "low") query.stock = { $gt: 0, $lte: LOW_STOCK_THRESHOLD };
    else if (stock === "in") query.stock = { $gt: LOW_STOCK_THRESHOLD };

    const sortKey = SORTS[sort] ? sort : "stock_asc";

    const totalProducts = await Product.countDocuments(query);
    const totalPages = Math.max(1, Math.ceil(totalProducts / limit));
    const currentPage = Math.min(Math.max(1, parseInt(page, 10) || 1), totalPages);

    const products = await Product.find(query)
        .populate("category", "name")
        .sort(SORTS[sortKey])
        .collation({ locale: "en", strength: 2 })
        .skip((currentPage - 1) * limit)
        .limit(limit)
        .lean();

    // Headline numbers for the cards above the table
    const [outOfStock, lowStock, totalUnits] = await Promise.all([
        Product.countDocuments({ isDeleted: false, stock: 0 }),
        Product.countDocuments({ isDeleted: false, stock: { $gt: 0, $lte: LOW_STOCK_THRESHOLD } }),
        Product.aggregate([{ $match: { isDeleted: false } }, { $group: { _id: null, units: { $sum: "$stock" } } }]),
    ]);

    return {
        products,
        totalProducts,
        totalPages,
        currentPage,
        sort: sortKey,
        stock: ["out", "low", "in"].includes(stock) ? stock : "",
        summary: { outOfStock, lowStock, totalUnits: totalUnits.length ? totalUnits[0].units : 0 },
    };
};

/** Sets the stock of one product to an exact number. */
const updateStock = async (productId, value) => {
    if (!mongoose.isValidObjectId(productId)) return { success: false, message: "Product not found" };

    const stock = Number(value);
    if (value === "" || value === null || value === undefined || !Number.isInteger(stock) || stock < 0 || stock > 100000) {
        return { success: false, message: "Stock must be a whole number between 0 and 100000" };
    }

    const product = await Product.findOneAndUpdate({ _id: productId, isDeleted: false }, { $set: { stock } }, { new: true }).lean();
    if (!product) return { success: false, message: "Product not found" };

    return { success: true, message: `Stock updated to ${stock}`, stock: product.stock };
};

module.exports = { getInventory, updateStock };
