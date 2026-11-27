const {
    getProducts,
    getProductById,
    createProduct,
    updateProduct,
    softDeleteProduct,
    restoreProduct,
    toggleProductListing,
} = require("../../services/admin/productService");
const { getSelectableCategories } = require("../../services/admin/categoryService");
const { deleteImages: removeFiles } = require("../../utils/cloudinary");
const {
    ADMIN_PAGE_SIZE,
    PRODUCT_MIN_IMAGES,
    PRODUCT_MAX_IMAGES,
} = require("../../config/constants");

// Images were already uploaded to Cloudinary by the productUpload middleware.
const uploadedUrls = (req) => req.uploadedImages || [];

const loadProducts = async (req, res) => {
    try {
        const search = String(req.query.search || "");
        const category = String(req.query.category || "");
        const page = Number(req.query.page) || 1;
        const deleted = req.query.view === "deleted";

        const [result, categories] = await Promise.all([
            getProducts({ search, category, page, limit: ADMIN_PAGE_SIZE, deleted }),
            getSelectableCategories(),
        ]);

        const viewData = {
            title: "Product Management",
            products: result.products,
            categories,
            search,
            category,
            currentPage: result.currentPage,
            totalPages: result.totalPages,
            totalProducts: result.totalProducts,
            deleted,
        };

        if (req.xhr) return res.render("admin/partials/productTable", viewData);

        res.render("admin/products", viewData);
    } catch (error) {
        console.error("Load Products Error:", error);
        res.status(500).send("Something went wrong");
    }
};

const loadAddProduct = async (req, res) => {
    try {
        const categories = await getSelectableCategories();
        res.render("admin/product-form", {
            title: "Add Product",
            product: null,
            categories,
            minImages: PRODUCT_MIN_IMAGES,
            maxImages: PRODUCT_MAX_IMAGES,
        });
    } catch (error) {
        console.error("Load Add Product Error:", error);
        res.status(500).send("Something went wrong");
    }
};

const loadEditProduct = async (req, res) => {
    try {
        const product = await getProductById(req.params.productId);
        if (!product) return res.redirect("/admin/products");

        const categories = await getSelectableCategories();
        // Keep the product's current category selectable even if it was unlisted since.
        if (!categories.some((c) => c._id.toString() === product.category.toString())) {
            const Category = require("../../models/admin/categoryModel");
            const current = await Category.findOne({ _id: product.category, isDeleted: false }).lean();
            if (current) categories.push(current);
        }

        res.render("admin/product-form", {
            title: "Edit Product",
            product,
            categories,
            minImages: PRODUCT_MIN_IMAGES,
            maxImages: PRODUCT_MAX_IMAGES,
        });
    } catch (error) {
        console.error("Load Edit Product Error:", error);
        res.status(500).send("Something went wrong");
    }
};

const addProductController = async (req, res) => {
    const newImages = uploadedUrls(req);
    try {
        const result = await createProduct(req.body, newImages);
        if (!result.success) {
            await removeFiles(newImages); // don't leave orphaned uploads on Cloudinary
            return res.status(400).json(result);
        }
        return res.status(201).json({ success: true, message: result.message, redirect: "/admin/products" });
    } catch (error) {
        await removeFiles(newImages);
        console.error("Add Product Error:", error);
        res.status(500).json({ success: false, message: "Something went wrong" });
    }
};

const editProductController = async (req, res) => {
    const newImages = uploadedUrls(req);
    try {
        const result = await updateProduct(req.params.productId, req.body, newImages);
        if (!result.success) {
            await removeFiles(newImages);
            return res.status(result.errors ? 400 : 404).json(result);
        }
        return res.json({ success: true, message: result.message, redirect: "/admin/products" });
    } catch (error) {
        await removeFiles(newImages);
        console.error("Edit Product Error:", error);
        res.status(500).json({ success: false, message: "Something went wrong" });
    }
};

const deleteProductController = async (req, res) => {
    try {
        const result = await softDeleteProduct(req.params.productId);
        return res.status(result.success ? 200 : 404).json(result);
    } catch (error) {
        console.error("Delete Product Error:", error);
        res.status(500).json({ success: false, message: "Something went wrong" });
    }
};

const restoreProductController = async (req, res) => {
    try {
        const result = await restoreProduct(req.params.productId);
        return res.status(result.success ? 200 : 409).json(result);
    } catch (error) {
        console.error("Restore Product Error:", error);
        res.status(500).json({ success: false, message: "Something went wrong" });
    }
};

const toggleProductController = async (req, res) => {
    try {
        const result = await toggleProductListing(req.params.productId);
        return res.status(result.success ? 200 : 404).json(result);
    } catch (error) {
        console.error("Toggle Product Error:", error);
        res.status(500).json({ success: false, message: "Something went wrong" });
    }
};

module.exports = {
    loadProducts,
    loadAddProduct,
    loadEditProduct,
    addProductController,
    editProductController,
    deleteProductController,
    restoreProductController,
    toggleProductController,
};
