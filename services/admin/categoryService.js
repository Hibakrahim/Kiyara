const mongoose = require("mongoose");
const Category = require("../../models/admin/categoryModel");
const escapeRegex = require("../../utils/escapeRegex");

const NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9 &'\-]{1,39}$/;

const validateCategoryInput = ({ name = "", description = "" }) => {
    const errors = {};
    const cleanName = String(name).trim().replace(/\s+/g, " ");
    const cleanDescription = String(description).trim();

    if (!cleanName) errors.name = "Category name is required";
    else if (!NAME_PATTERN.test(cleanName)) {
        errors.name = "Name must be 2-40 characters (letters, numbers, spaces, & ' -)";
    }
    if (cleanDescription.length > 200) errors.description = "Description can be at most 200 characters";

    return { errors, cleanName, cleanDescription };
};

// Case-insensitive duplicate check among categories that are not deleted.
const nameExists = async (name, excludeId = null) => {
    const query = { isDeleted: false, name: new RegExp(`^${escapeRegex(name)}$`, "i") };
    if (excludeId) query._id = { $ne: excludeId };
    return !!(await Category.exists(query));
};

/**
 * Backend search + pagination. Always sorted newest first (descending).
 */
const getCategories = async ({ search = "", page = 1, limit = 8, deleted = false }) => {
    const query = { isDeleted: deleted };
    const term = String(search).trim();
    if (term) {
        const rx = new RegExp(escapeRegex(term), "i");
        query.$or = [{ name: rx }, { description: rx }];
    }

    const totalCategories = await Category.countDocuments(query);
    const totalPages = Math.max(1, Math.ceil(totalCategories / limit));
    const currentPage = Math.min(Math.max(1, Number(page) || 1), totalPages);

    const categories = await Category.find(query)
        .sort(deleted ? { deletedAt: -1, _id: -1 } : { createdAt: -1, _id: -1 })
        .skip((currentPage - 1) * limit)
        .limit(limit)
        .lean();

    return { categories, totalCategories, totalPages, currentPage };
};

// Categories shown in the product form's dropdown.
const getSelectableCategories = async () =>
    Category.find({ isDeleted: false, isListed: true }).sort({ name: 1 }).collation({ locale: "en", strength: 2 }).lean();

const createCategory = async (input) => {
    const { errors, cleanName, cleanDescription } = validateCategoryInput(input);
    if (Object.keys(errors).length) return { success: false, errors };

    if (await nameExists(cleanName)) {
        return { success: false, errors: { name: "A category with this name already exists" } };
    }

    try {
        const category = await Category.create({ name: cleanName, description: cleanDescription });
        return { success: true, message: "Category added successfully", category };
    } catch (err) {
        if (err.code === 11000) return { success: false, errors: { name: "A category with this name already exists" } };
        throw err;
    }
};

const updateCategory = async (id, input) => {
    if (!mongoose.isValidObjectId(id)) return { success: false, message: "Category not found" };

    const category = await Category.findOne({ _id: id, isDeleted: false });
    if (!category) return { success: false, message: "Category not found" };

    const { errors, cleanName, cleanDescription } = validateCategoryInput(input);
    if (Object.keys(errors).length) return { success: false, errors };

    if (await nameExists(cleanName, category._id)) {
        return { success: false, errors: { name: "A category with this name already exists" } };
    }

    category.name = cleanName;
    category.description = cleanDescription;
    try {
        await category.save();
    } catch (err) {
        if (err.code === 11000) return { success: false, errors: { name: "A category with this name already exists" } };
        throw err;
    }
    return { success: true, message: "Category updated successfully" };
};

const softDeleteCategory = async (id) => {
    if (!mongoose.isValidObjectId(id)) return { success: false, message: "Category not found" };

    const category = await Category.findOne({ _id: id, isDeleted: false });
    if (!category) return { success: false, message: "Category not found" };

    category.isDeleted = true;
    category.deletedAt = new Date();
    await category.save();
    return { success: true, message: "Category deleted successfully" };
};

/** Brings a soft-deleted category back. */
const restoreCategory = async (id) => {
    if (!mongoose.isValidObjectId(id)) return { success: false, message: "Category not found" };

    const category = await Category.findOne({ _id: id, isDeleted: true });
    if (!category) return { success: false, message: "Deleted category not found" };

    // Names are unique among active categories, so a newer category with the same name blocks the restore.
    if (await nameExists(category.name)) {
        return { success: false, message: `Cannot restore: an active category named "${category.name}" already exists. Rename or delete it first.` };
    }

    category.isDeleted = false;
    category.deletedAt = null;
    try {
        await category.save();
    } catch (err) {
        if (err.code === 11000) return { success: false, message: "Cannot restore: an active category with this name already exists" };
        throw err;
    }
    return { success: true, message: "Category restored successfully" };
};

const toggleCategoryListing = async (id) => {
    if (!mongoose.isValidObjectId(id)) return { success: false, message: "Category not found" };

    const category = await Category.findOne({ _id: id, isDeleted: false });
    if (!category) return { success: false, message: "Category not found" };

    category.isListed = !category.isListed;
    await category.save();
    return {
        success: true,
        message: category.isListed ? "Category listed - its products are visible again" : "Category unlisted - its products are hidden",
    };
};

module.exports = {
    getCategories,
    getSelectableCategories,
    createCategory,
    updateCategory,
    softDeleteCategory,
    restoreCategory,
    toggleCategoryListing,
};
