const { getOrders, getOrder, updateOrderStatus, decideReturn } = require("../../services/admin/orderService");
const { ADMIN_PAGE_SIZE } = require("../../config/constants");
const { ADMIN_STATUSES, STATUS_LABELS, canAdminChange } = require("../../config/orderStatus");

const loadOrders = async (req, res) => {
    try {
        const result = await getOrders({
            search: req.query.search,
            status: req.query.status,
            sort: req.query.sort,
            page: req.query.page,
            limit: ADMIN_PAGE_SIZE,
        });

        const viewData = {
            title: "Order Management",
            orders: result.orders,
            search: String(req.query.search || "").trim(),
            status: result.status,
            sort: result.sort,
            currentPage: result.currentPage,
            totalPages: result.totalPages,
            totalOrders: result.totalOrders,
        };

        if (req.xhr) return res.render("admin/partials/orderTable", viewData);
        res.render("admin/orders", viewData);
    } catch (error) {
        console.error("Admin Load Orders Error:", error);
        res.status(500).send("Something went wrong");
    }
};

const loadOrderDetails = async (req, res) => {
    try {
        const order = await getOrder(req.params.orderId);
        if (!order) return res.redirect("/admin/orders");

        res.render("admin/order-detail", {
            title: `Order ${order.orderId}`,
            order,
            // Only statuses the order can legally move to are offered
            allowedStatuses: ADMIN_STATUSES.filter((s) => canAdminChange(order.status, s)),
        });
    } catch (error) {
        console.error("Admin Order Details Error:", error);
        res.status(500).send("Something went wrong");
    }
};

const updateStatusController = async (req, res) => {
    try {
        const result = await updateOrderStatus(req.params.orderId, req.body.status);
        res.status(result.success ? 200 : 400).json(result);
    } catch (error) {
        console.error("Admin Update Status Error:", error);
        res.status(500).json({ success: false, message: "Something went wrong" });
    }
};

// PATCH /admin/orders/:orderId/items/:itemId/returns/:returnId  { decision: "APPROVED" | "REJECTED", note }
const decideReturnController = async (req, res) => {
    try {
        const { orderId, itemId, returnId } = req.params;
        const result = await decideReturn(orderId, itemId, returnId, String(req.body.decision || "").toUpperCase(), req.body.note);
        res.status(result.success ? 200 : 400).json(result);
    } catch (error) {
        console.error("Admin Decide Return Error:", error);
        res.status(500).json({ success: false, message: "Something went wrong" });
    }
};

module.exports = { loadOrders, loadOrderDetails, updateStatusController, decideReturnController };
