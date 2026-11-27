const Order = require("../../models/user/orderModel");
const escapeRegex = require("../../utils/escapeRegex");
const mongoose = require("mongoose");
const { updateOrderWithPlan, ORDER_ID_PATTERN } = require("../user/orderService");
const { planCancel, planReturnDecision } = require("../../helpers/orderItems");
const { ADMIN_STATUSES, STATUS_LABELS, ADMIN_CANCELLABLE, canAdminChange } = require("../../config/orderStatus");
const { RETURN_REASON_MAX } = require("../../config/constants");

const SORTS = {
    date_desc: { createdAt: -1, _id: -1 }, // default: newest order first
    date_asc: { createdAt: 1, _id: 1 },
    total_desc: { total: -1, _id: -1 },
    total_asc: { total: 1, _id: 1 },
};

const ALL_STATUSES = Object.keys(STATUS_LABELS);

/** Search (order id / customer), status filter, sort and pagination - all in MongoDB. */
const getOrders = async ({ search = "", status = "", sort = "date_desc", page = 1, limit = 8 }) => {
    const and = [];

    const term = String(search || "").trim().slice(0, 60);
    if (term) {
        const rx = new RegExp(escapeRegex(term), "i");
        and.push({ $or: [{ orderId: rx }, { customerName: rx }, { customerEmail: rx }, { customerPhone: rx }] });
    }
    if (status === "RETURN_REQUESTED") {
        // "Return requested" = at least one return request is waiting for a decision
        and.push({ $or: [{ status: "RETURN_REQUESTED" }, { "items.returns.status": "REQUESTED" }] });
    } else if (ALL_STATUSES.includes(status)) {
        and.push({ status });
    }
    const query = and.length ? { $and: and } : {};

    const sortKey = SORTS[sort] ? sort : "date_desc";

    const totalOrders = await Order.countDocuments(query);
    const totalPages = Math.max(1, Math.ceil(totalOrders / limit));
    const currentPage = Math.min(Math.max(1, parseInt(page, 10) || 1), totalPages);

    const orders = await Order.find(query)
        .sort(SORTS[sortKey])
        .skip((currentPage - 1) * limit)
        .limit(limit)
        .lean();

    return { orders, totalOrders, totalPages, currentPage, sort: sortKey, status: ALL_STATUSES.includes(status) ? status : "" };
};

const getOrder = async (orderId) => {
    if (!ORDER_ID_PATTERN.test(String(orderId))) return null;
    return Order.findOne({ orderId }).populate("user", "firstName lastName email phone").lean();
};

const updateOrderStatus = async (orderId, newStatus) => {
    if (!ORDER_ID_PATTERN.test(String(orderId))) return { success: false, message: "Order not found" };
    if (!ADMIN_STATUSES.includes(newStatus)) return { success: false, message: "Invalid status" };

    const order = await Order.findOne({ orderId }).lean();
    if (!order) return { success: false, message: "Order not found" };

    if (!canAdminChange(order.status, newStatus)) {
        return { success: false, message: `Cannot change status from ${STATUS_LABELS[order.status]} to ${STATUS_LABELS[newStatus]}` };
    }

    // An online order only moves forward once the money has actually arrived.
    if (newStatus !== "CANCELLED" && order.paymentMethod !== "COD" && order.paymentStatus !== "PAID") {
        return { success: false, message: "The online payment for this order is not complete, so it cannot be processed yet" };
    }

    if (newStatus === "CANCELLED") {
        // Same quantity-aware cancel as the customer's: only the units not yet cancelled go back to stock, exactly once.
        const result = await updateOrderWithPlan({ orderId }, (current) =>
            planCancel(current, null, "Cancelled by admin", { by: "ADMIN", allowedStatuses: ADMIN_CANCELLABLE })
        );
        if (!result.success) return { success: false, message: result.message };
        return { success: true, message: result.plan && result.plan.refund ? `Order cancelled, stock restored and $${result.plan.refund.amount.toFixed(2)} refunded to the customer's wallet` : "Order cancelled and stock restored" };
    }

    const set = { status: newStatus };
    if (newStatus === "DELIVERED") {
        set.deliveredAt = new Date();
        set.paymentStatus = "PAID"; // Cash on Delivery is collected on delivery
    }

    // Only applies if the status is still what the admin saw
    const updated = await Order.findOneAndUpdate({ orderId, status: order.status }, { $set: set, $inc: { __v: 1 } }, { new: true }).lean();
    if (!updated) return { success: false, message: "Order status was changed by someone else. Reload and try again." };

    return { success: true, message: `Order marked as ${STATUS_LABELS[newStatus]}`, status: newStatus };
};

/** Approve or reject one return request. Approving puts the returned units back into stock. */
const decideReturn = async (orderId, itemId, returnId, decision, note) => {
    if (!ORDER_ID_PATTERN.test(String(orderId))) return { success: false, message: "Order not found" };
    if (!mongoose.isValidObjectId(itemId) || !mongoose.isValidObjectId(returnId)) {
        return { success: false, message: "Return request not found" };
    }

    const text = String(note || "").trim().replace(/\s+/g, " ").slice(0, RETURN_REASON_MAX);

    const result = await updateOrderWithPlan({ orderId }, (order) => planReturnDecision(order, itemId, returnId, decision, text));
    if (!result.success) return { success: false, message: result.message };
    return { success: true, message: result.plan.message };
};

module.exports = { getOrders, getOrder, updateOrderStatus, decideReturn };
