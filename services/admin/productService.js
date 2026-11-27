const mongoose = require("mongoose");
const Product = require("../../models/admin/productModel");
const Category = require("../../models/admin/categoryModel");
const escapeRegex = require("../../utils/escapeRegex");
const { deleteImages } = require("../../utils/cloudinary");
const { refreshPrices } = require("./offerService");
const { PRODUCT_MIN_IMAGES, PRODUCT_MAX_IMAGES } = require("../../config/constants");

const validateProductInput = async (body, imageCount) => {
    const errors = {};

    const name = String(body.name || "").trim().replace(/\s+/g, " ");
    const brand = String(body.brand || "").trim();
    const description = String(body.description || "").trim();
    const price = Number(body.price);
    const discountPercent = body.discountPercent === "" || body.discountPercent === undefined ? 0 : Number(body.discountPercent);
    const stock = Number(body.stock);

    const highlights = String(body.highlights || "")
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean);

    if (name.length < 3 || name.length > 100) errors.name = "Product name must be 3-100 characters";
    if (brand.length > 50) errors.brand = "Brand can be at most 50 characters";
    if (description.length < 10 || description.length > 2000) errors.description = "Description must be 10-2000 characters";

    if (body.price === "" || body.price === undefined || Number.isNaN(price) || price <= 0 || price > 10000000) {
        errors.price = "Enter a valid price greater than 0";
    }
    if (Number.isNaN(discountPercent) || discountPercent < 0 || discountPercent > 90) {
        errors.discountPercent = "Discount must be between 0 and 90";
    }
    if (body.stock === "" || body.stock === undefined || !Number.isInteger(stock) || stock < 0 || stock > 100000) {
        errors.stock = "Stock must be a whole number (0 or more)";
    }
    if (highlights.length > 8) errors.highlights = "Add at most 8 highlights";
    else if (highlights.some((h) => h.length > 120)) errors.highlights = "Each highlight can be at most 120 characters";

    let category = null;
    if (!mongoose.isValidObjectId(body.category)) {
        errors.category = "Select a category";
    } else {
        category = await Category.findOne({ _id: body.category, isDeleted: false });
        if (!category) errors.category = "Selected category does not exist";
    }

    if (imageCount < PRODUCT_MIN_IMAGES) errors.images = `Please add at least ${PRODUCT_MIN_IMAGES} images`;
    else if (imageCount > PRODUCT_MAX_IMAGES) errors.images = `You can add at most ${PRODUCT_MAX_IMAGES} images`;

    return {
        errors,
        data: { name, brand, description, price, manualDiscountPercent: discountPercent, stock, highlights, category: category && category._id },
    };
};

/** Backend search + category filter + pagination, newest first. */
const getProducts = async ({ search = "", category = "", page = 1, limit = 8, deleted = false }) => {
    const query = { isDeleted: deleted };
    const term = String(search).trim();

    if (term) {
        const rx = new RegExp(escapeRegex(term), "i");
        query.$or = [{ name: rx }, { brand: rx }];
    }
    if (mongoose.isValidObjectId(category)) query.category = category;

    const totalProducts = await Product.countDocuments(query);
    const totalPages = Math.max(1, Math.ceil(totalProducts / limit));
    const currentPage = Math.min(Math.max(1, Number(page) || 1), totalPages);

    const products = await Product.find(query)
        .populate("category", "name isListed isDeleted")
        .sort(deleted ? { deletedAt: -1, _id: -1 } : { createdAt: -1, _id: -1 })
        .skip((currentPage - 1) * limit)
        .limit(limit)
        .lean();

    return { products, totalProducts, totalPages, currentPage };
};

const getProductById = async (id) => {
    if (!mongoose.isValidObjectId(id)) return null;
    return Product.findOne({ _id: id, isDeleted: false }).lean();
};

/**
 * newImages: Cloudinary URLs of the freshly uploaded (already cropped) images.
 */
const createProduct = async (body, newImages) => {
    const { errors, data } = await validateProductInput(body, newImages.length);
    if (Object.keys(errors).length) return { success: false, errors };

    const product = new Product({
        ...data,
        images: newImages,
        isListed: body.isListed === "true" || body.isListed === "on",
    });
    await product.save();
    await refreshPrices({ productIds: [product._id] }); // picks up an active category / product offer straight away
    return { success: true, message: "Product added successfully", product };
};

const updateProduct = async (id, body, newImages) => {
    if (!mongoose.isValidObjectId(id)) return { success: false, message: "Product not found" };

    const product = await Product.findOne({ _id: id, isDeleted: false });
    if (!product) return { success: false, message: "Product not found" };

    // Which of the existing images the admin removed in the form.
    let removed = [];
    try {
        removed = JSON.parse(body.removeImages || "[]");
        if (!Array.isArray(removed)) removed = [];
    } catch (e) {
        removed = [];
    }
    removed = removed.filter((img) => product.images.includes(img));

    const kept = product.images.filter((img) => !removed.includes(img));
    const finalImages = [...kept, ...newImages];

    const { errors, data } = await validateProductInput(body, finalImages.length);
    if (Object.keys(errors).length) return { success: false, errors };

    Object.assign(product, data, {
        images: finalImages,
        isListed: body.isListed === "true" || body.isListed === "on",
    });
    await product.save();
    await refreshPrices({ productIds: [product._id] }); // price or category may have changed

    // Only delete the old images (from Cloudinary) once the DB update has succeeded.
    await deleteImages(removed);

    return { success: true, message: "Product updated successfully" };
};

const softDeleteProduct = async (id) => {
    if (!mongoose.isValidObjectId(id)) return { success: false, message: "Product not found" };

    const product = await Product.findOne({ _id: id, isDeleted: false });
    if (!product) return { success: false, message: "Product not found" };

    product.isDeleted = true;
    product.deletedAt = new Date();
    await product.save();
    return { success: true, message: "Product deleted successfully" };
};

/** Brings a soft-deleted product back (its category must still exist). */
const restoreProduct = async (id) => {
    if (!mongoose.isValidObjectId(id)) return { success: false, message: "Product not found" };

    const product = await Product.findOne({ _id: id, isDeleted: true }).populate("category", "name isDeleted");
    if (!product) return { success: false, message: "Deleted product not found" };

    if (!product.category || product.category.isDeleted) {
        return { success: false, message: "Cannot restore: its category is deleted. Restore the category first." };
    }

    product.isDeleted = false;
    product.deletedAt = null;
    await product.save();
    return { success: true, message: "Product restored successfully" };
};

const toggleProductListing = async (id) => {
    if (!mongoose.isValidObjectId(id)) return { success: false, message: "Product not found" };

    const product = await Product.findOne({ _id: id, isDeleted: false });
    if (!product) return { success: false, message: "Product not found" };

    product.isListed = !product.isListed;
    await product.save();
    return { success: true, message: product.isListed ? "Product listed" : "Product unlisted - hidden from the store" };
};

module.exports = {
    getProducts,
    getProductById,
    createProduct,
    updateProduct,
    softDeleteProduct,
    restoreProduct,
    toggleProductListing,
};
