const {
    getCategories,
    createCategory,
    updateCategory,
    softDeleteCategory,
    restoreCategory,
    toggleCategoryListing,
} = require("../../services/admin/categoryService");
const { ADMIN_PAGE_SIZE } = require("../../config/constants");

const loadCategories = async (req, res) => {
    try {
        const search = String(req.query.search || "");
        const page = Number(req.query.page) || 1;

        const deleted = req.query.view === "deleted";

        const result = await getCategories({ search, page, limit: ADMIN_PAGE_SIZE, deleted });

        const viewData = {
            title: "Category Management",
            categories: result.categories,
            search,
            currentPage: result.currentPage,
            totalPages: result.totalPages,
            totalCategories: result.totalCategories,
            pageSize: ADMIN_PAGE_SIZE,
            deleted,
        };

        // AJAX request (search / pagination) -> only the table fragment.
        if (req.xhr) return res.render("admin/partials/categoryTable", viewData);

        res.render("admin/categories", viewData);
    } catch (error) {
        console.error("Load Categories Error:", error);
        res.status(500).send("Something went wrong");
    }
};

const addCategoryController = async (req, res) => {
    try {
        const result = await createCategory(req.body);
        return res.status(result.success ? 201 : 400).json(result.success ? { success: true, message: result.message } : result);
    } catch (error) {
        console.error("Add Category Error:", error);
        res.status(500).json({ success: false, message: "Something went wrong" });
    }
};

const editCategoryController = async (req, res) => {
    try {
        const result = await updateCategory(req.params.categoryId, req.body);
        return res.status(result.success ? 200 : result.errors ? 400 : 404).json(result);
    } catch (error) {
        console.error("Edit Category Error:", error);
        res.status(500).json({ success: false, message: "Something went wrong" });
    }
};

const deleteCategoryController = async (req, res) => {
    try {
        const result = await softDeleteCategory(req.params.categoryId);
        return res.status(result.success ? 200 : 404).json(result);
    } catch (error) {
        console.error("Delete Category Error:", error);
        res.status(500).json({ success: false, message: "Something went wrong" });
    }
};

const restoreCategoryController = async (req, res) => {
    try {
        const result = await restoreCategory(req.params.categoryId);
        return res.status(result.success ? 200 : 409).json(result);
    } catch (error) {
        console.error("Restore Category Error:", error);
        res.status(500).json({ success: false, message: "Something went wrong" });
    }
};

const toggleCategoryController = async (req, res) => {
    try {
        const result = await toggleCategoryListing(req.params.categoryId);
        return res.status(result.success ? 200 : 404).json(result);
    } catch (error) {
        console.error("Toggle Category Error:", error);
        res.status(500).json({ success: false, message: "Something went wrong" });
    }
};

module.exports = {
    loadCategories,
    addCategoryController,
    editCategoryController,
    deleteCategoryController,
    restoreCategoryController,
    toggleCategoryController,
};
