const {
    getUserOrders,
    getUserOrder,
    cancelOrder,
    cancelOrderItem,
    requestReturn,
} = require("../../services/user/orderService");
const { buildInvoicePdf } = require("../../utils/pdfInvoice");
const { CUSTOMER_CANCELLABLE } = require("../../config/orderStatus");
const { orderTotals } = require("../../helpers/orderItems");

const loadOrders = async (req, res) => {
    try {
        const result = await getUserOrders(req.session.userId, { search: req.query.search, page: req.query.page });
        res.render("user/orders", {
            title: "My Orders | KIYARA",
            active: "orders",
            orders: result.orders,
            search: result.search,
            total: result.total,
            totalPages: result.totalPages,
            currentPage: result.currentPage,
        });
    } catch (error) {
        console.error("Load Orders Error:", error);
        res.status(500).send("Something went wrong");
    }
};

const loadOrderDetails = async (req, res) => {
    try {
        const order = await getUserOrder(req.session.userId, req.params.orderId);
        if (!order) return res.redirect("/orders");

        const totals = orderTotals(order);
        res.render("user/order-details", {
            title: `Order ${order.orderId} | KIYARA`,
            active: "orders",
            order,
            // what the customer may still do, worked out from the quantities (see helpers/orderItems.js)
            canCancel: CUSTOMER_CANCELLABLE.includes(order.status) && totals.cancellable > 0,
            canReturn: order.status === "DELIVERED" && totals.returnable > 0,
            canInvoice: order.status !== "CANCELLED",
        });
    } catch (error) {
        console.error("Load Order Details Error:", error);
        res.status(500).send("Something went wrong");
    }
};

const loadOrderSuccess = async (req, res) => {
    try {
        const order = await getUserOrder(req.session.userId, req.params.orderId);
        if (!order) return res.redirect("/orders");

        // Only a placed order has a success page: an unpaid online order goes to its failure page / details.
        if (order.paymentStatus === "FAILED") return res.redirect(`/orders/${order.orderId}/payment-failed`);
        if (order.paymentMethod !== "COD" && order.paymentStatus !== "PAID") return res.redirect(`/orders/${order.orderId}`);

        res.render("user/order-success", { title: "Order placed | KIYARA", order });
    } catch (error) {
        console.error("Order Success Error:", error);
        res.status(500).send("Something went wrong");
    }
};

const respond = (res, result) => res.status(result.success ? 200 : 400).json(result);

const cancelOrderController = async (req, res) => {
    try {
        respond(res, await cancelOrder(req.session.userId, req.params.orderId, req.body.reason));
    } catch (error) {
        console.error("Cancel Order Error:", error);
        res.status(500).json({ success: false, message: "Something went wrong" });
    }
};

const cancelOrderItemController = async (req, res) => {
    try {
        const { quantity, reason } = req.body;
        respond(res, await cancelOrderItem(req.session.userId, req.params.orderId, req.params.itemId, quantity, reason));
    } catch (error) {
        console.error("Cancel Order Item Error:", error);
        res.status(500).json({ success: false, message: "Something went wrong" });
    }
};

// POST /orders/:orderId/items/:itemId/return  { quantity, reason } - return some units of one item
const returnItemController = async (req, res) => {
    try {
        const { quantity, reason } = req.body;
        respond(res, await requestReturn(req.session.userId, req.params.orderId, { itemId: req.params.itemId, quantity, reason }));
    } catch (error) {
        console.error("Return Item Error:", error);
        res.status(500).json({ success: false, message: "Something went wrong" });
    }
};

// POST /orders/:orderId/return  { reason } - return every unit that can still be returned
const returnOrderController = async (req, res) => {
    try {
        respond(res, await requestReturn(req.session.userId, req.params.orderId, { itemId: null, reason: req.body.reason }));
    } catch (error) {
        console.error("Return Order Error:", error);
        res.status(500).json({ success: false, message: "Something went wrong" });
    }
    console.log(returnOrderController)
};

const downloadInvoice = async (req, res) => {
    try {
        const order = await getUserOrder(req.session.userId, req.params.orderId);
        if (!order) return res.redirect("/orders");
        if (order.status === "CANCELLED") return res.redirect(`/orders/${order.orderId}`);

        const pdf = buildInvoicePdf(order);
        res.set({
            "Content-Type": "application/pdf",
            "Content-Disposition": `attachment; filename="Invoice-${order.orderId}.pdf"`,
            "Content-Length": pdf.length,
        });
        res.send(pdf);
    } catch (error) {
        console.error("Invoice Error:", error);
        res.status(500).send("Could not generate the invoice");
    }
};



module.exports = {
    loadOrders,
    loadOrderDetails,
    loadOrderSuccess,
    cancelOrderController,
    cancelOrderItemController,
    returnItemController,
    returnOrderController,
    downloadInvoice,
};
