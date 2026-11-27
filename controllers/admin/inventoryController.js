const { getInventory, updateStock } = require("../../services/admin/inventoryService");
const { ADMIN_PAGE_SIZE, LOW_STOCK_THRESHOLD } = require("../../config/constants");

const loadInventory = async (req, res) => {
    try {
        const result = await getInventory({
            search: req.query.search,
            stock: req.query.stock,
            sort: req.query.sort,
            page: req.query.page,
            limit: ADMIN_PAGE_SIZE,
        });

        const viewData = {
            title: "Inventory",
            products: result.products,
            summary: result.summary,
            search: String(req.query.search || "").trim(),
            stock: result.stock,
            sort: result.sort,
            currentPage: result.currentPage,
            totalPages: result.totalPages,
            totalProducts: result.totalProducts,
            lowThreshold: LOW_STOCK_THRESHOLD,
        };

        if (req.xhr) return res.render("admin/partials/inventoryTable", viewData);
        res.render("admin/inventory", viewData);
    } catch (error) {
        console.error("Load Inventory Error:", error);
        res.status(500).send("Something went wrong");
    }
};

const updateStockController = async (req, res) => {
    try {
        const result = await updateStock(req.params.productId, req.body.stock);
        res.status(result.success ? 200 : 400).json(result);
    } catch (error) {
        console.error("Update Stock Error:", error);
        res.status(500).json({ success: false, message: "Something went wrong" });
    }
};

module.exports = { loadInventory, updateStockController };
