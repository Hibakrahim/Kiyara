/**
 * Pure order logic for per-quantity cancellation and returns. Nothing here
 * touches the database: every planner takes a plain order object and returns
 *   { ok: false, message }                                  - the request is invalid
 *   { ok: true, set, restock, message, ... }                - `set` is the exact $set to save,
 *                                                             `restock` the units to put back on the shelf
 * which keeps the rules easy to test and the service layer small.
 *
 * Quantity model for every order item (ordered = item.quantity):
 *   cancelled        units cancelled before delivery
 *   returnPending    units in a return request waiting for the admin
 *   returnApproved   units the admin accepted back (they go back to stock)
 *   returnRejected   units whose return was rejected (final - cannot be re-requested)
 *   cancellable      ordered - cancelled                         (only while the order is not yet out for delivery)
 *   returnable       ordered - cancelled - every return request  (only once the order is delivered)
 */
const { calculatePricing, round2 } = require("../services/user/pricingService");
const { STATUS_LABELS } = require("../config/orderStatus");

const sum = (list, pick) => list.reduce((total, x) => total + pick(x), 0);
const same = (a, b) => String(a) === String(b);

// Orders saved before per-quantity cancellation only had status = CANCELLED on the item.
const itemCancelledQty = (item) =>
    item.status === "CANCELLED" ? item.quantity : Math.min(item.quantity, Math.max(0, item.cancelledQty || 0));

const returnQty = (item, status) =>
    sum((item.returns || []).filter((r) => (status ? r.status === status : true)), (r) => r.quantity);

const qtyState = (item) => {
    const ordered = item.quantity;
    const cancelled = itemCancelledQty(item);
    const returnPending = returnQty(item, "REQUESTED");
    const returnApproved = returnQty(item, "APPROVED");
    const returnRejected = returnQty(item, "REJECTED");

    return {
        ordered,
        cancelled,
        returnPending,
        returnApproved,
        returnRejected,
        billed: ordered - cancelled, // units the customer is charged for
        cancellable: Math.max(0, ordered - cancelled),
        returnable: Math.max(0, ordered - cancelled - returnPending - returnApproved - returnRejected),
    };
};

const orderTotals = (order) => {
    const states = order.items.map(qtyState);
    return {
        ordered: sum(states, (s) => s.ordered),
        cancelled: sum(states, (s) => s.cancelled),
        returnPending: sum(states, (s) => s.returnPending),
        returnApproved: sum(states, (s) => s.returnApproved),
        returnable: sum(states, (s) => s.returnable),
        cancellable: sum(states, (s) => s.cancellable),
    };
};

/** Badge for lists and detail pages: delivery status, plus the return progress once delivered. */
const displayStatus = (order) => {
    if (order.status === "DELIVERED") {
        const t = orderTotals(order);
        if (t.returnPending > 0) return { key: "return_requested", label: "Return requested" };
        if (t.returnApproved > 0) return { key: "partially_returned", label: "Partially returned" };
    }
    return { key: String(order.status).toLowerCase(), label: STATUS_LABELS[order.status] || order.status };
};

// The coupon share of ONE unit of an item (the order coupon is split over its lines when the order is placed).
const couponUnit = (item) => ((item.couponDiscount || 0) > 0 && item.quantity > 0 ? item.couponDiscount / item.quantity : 0);

/** Money for `qty` units of an item: what was actually paid for them (offer price - coupon share) plus their tax. */
const unitsValue = (order, item, qty) =>
    round2((item.price - couponUnit(item)) * qty * (1 + (order.taxRate || 0) / 100));

const pricingLines = (items) =>
    items
        .map((i) => ({ mrp: i.mrp, price: i.price, couponUnit: couponUnit(i), quantity: i.quantity - itemCancelledQty(i) }))
        .filter((l) => l.quantity > 0);

/** selections: [{ itemId, quantity }] -> resolved, validated entries, or { error } */
const resolveSelections = (order, selections, pickAll) => {
    // null = "everything that is still possible" (cancel order / return all)
    if (selections === null) {
        const all = order.items.map((item) => ({ item, qty: pickAll(qtyState(item)) })).filter((e) => e.qty > 0);
        return all.length ? { entries: all } : { error: "There is nothing left to select" };
    }

    if (!Array.isArray(selections) || !selections.length) return { error: "Select at least one item" };

    const seen = new Set();
    const entries = [];
    for (const sel of selections) {
        const key = String(sel.itemId);
        if (seen.has(key)) return { error: "The same item was selected twice" };
        seen.add(key);

        const item = order.items.find((i) => same(i._id, sel.itemId));
        if (!item) return { error: "Item not found in this order" };

        if (!Number.isInteger(sel.quantity) || sel.quantity < 1) return { error: "Quantity must be a whole number of at least 1" };
        entries.push({ item, qty: sel.quantity });
    }
    return { entries };
};

// ---------------------------------------------------------------------------
// Cancel (before the order is out for delivery)
// ---------------------------------------------------------------------------
const planCancel = (order, selections, reason, { by = "CUSTOMER", allowedStatuses, now = new Date() } = {}) => {
    if (!allowedStatuses.includes(order.status)) {
        return { ok: false, message: "This order can no longer be cancelled" };
    }
    if (order.paymentMethod && order.paymentMethod !== "COD" && order.paymentStatus === "PENDING") {
        return { ok: false, message: "The payment for this order is still in progress. Please wait for it to finish." };
    }

    const resolved = resolveSelections(order, selections, (s) => s.cancellable);
    if (resolved.error) return { ok: false, message: resolved.error };

    for (const { item, qty } of resolved.entries) {
        const state = qtyState(item);
        if (state.cancellable < 1) return { ok: false, message: `"${item.name}" is already cancelled` };
        if (qty > state.cancellable) {
            return {
                ok: false,
                message: `You can cancel at most ${state.cancellable} of "${item.name}" (${state.cancelled} already cancelled)`,
            };
        }
    }

    const byId = new Map(resolved.entries.map((e) => [String(e.item._id), e.qty]));
    const restock = [];
    let refundAmount = 0;

    // The units of an online order whose payment failed are already back on the shelf: nothing to restock.
    const stockIsReserved = order.stockReserved !== false;

    const items = order.items.map((item) => {
        const qty = byId.get(String(item._id));
        if (!qty) return item;

        const cancelledQty = itemCancelledQty(item) + qty;
        if (stockIsReserved) restock.push({ product: item.product, quantity: qty });
        refundAmount += unitsValue(order, item, qty);

        return {
            ...item,
            cancelledQty,
            status: cancelledQty >= item.quantity ? "CANCELLED" : "ACTIVE",
            cancelReason: reason,
            cancelledAt: now,
            cancellations: [...(item.cancellations || []), { quantity: qty, reason, by, cancelledAt: now }],
        };
    });

    const set = { items };
    const lines = pricingLines(items);
    const fullyCancelled = lines.length === 0;

    if (fullyCancelled) {
        // Everything is cancelled: the original totals stay as the record of what was ordered.
        set.status = "CANCELLED";
        set.cancelReason = reason;
        set.cancelledAt = now;
    } else {
        Object.assign(set, calculatePricing(lines, { shippingOverride: order.shipping }));
    }

    // Cancelling needs no admin approval: money that was already paid (online / wallet) goes straight back to the
    // wallet. Shipping is returned only when the whole order ends up cancelled.
    let refund = null;
    if (order.paymentStatus === "PAID") {
        const amount = round2(refundAmount + (fullyCancelled ? order.shipping || 0 : 0));
        if (amount > 0) {
            refund = { amount, reason: "ORDER_CANCELLED", key: `cancel:${order._id}:${order.__v || 0}` };
            set.cancelRefundTotal = round2((order.cancelRefundTotal || 0) + amount);
        }
    }

    const units = sum(resolved.entries, (e) => e.qty);
    const base = fullyCancelled ? "Order cancelled" : `${units} item${units === 1 ? "" : "s"} cancelled`;
    return {
        ok: true,
        set,
        restock,
        refund,
        fullyCancelled,
        message: refund ? `${base}. $${refund.amount.toFixed(2)} was refunded to your wallet` : base,
    };
};

// ---------------------------------------------------------------------------
// Return request (after delivery)
// ---------------------------------------------------------------------------
const planReturnRequest = (order, selections, reason, { now = new Date(), idGen } = {}) => {
    if (order.status !== "DELIVERED") return { ok: false, message: "Only delivered orders can be returned" };

    const resolved = resolveSelections(order, selections, (s) => s.returnable);
    if (resolved.error) return { ok: false, message: resolved.error };

    for (const { item, qty } of resolved.entries) {
        const state = qtyState(item);
        if (state.returnable < 1) return { ok: false, message: `No units of "${item.name}" can be returned any more` };
        if (qty > state.returnable) {
            return { ok: false, message: `You can return at most ${state.returnable} of "${item.name}"` };
        }
    }

    const byId = new Map(resolved.entries.map((e) => [String(e.item._id), e.qty]));
    const items = order.items.map((item) => {
        const qty = byId.get(String(item._id));
        if (!qty) return item;
        return {
            ...item,
            returns: [
                ...(item.returns || []),
                { _id: idGen(), quantity: qty, reason, status: "REQUESTED", requestedAt: now, decidedAt: null, adminNote: "", refundAmount: 0 },
            ],
        };
    });

    const units = sum(resolved.entries, (e) => e.qty);
    return {
        ok: true,
        set: { items },
        restock: [],
        message: `Return requested for ${units} item${units === 1 ? "" : "s"}. We will review it shortly.`,
    };
};

// ---------------------------------------------------------------------------
// Admin decision on one return request
// ---------------------------------------------------------------------------
const planReturnDecision = (order, itemId, returnId, decision, note, { now = new Date() } = {}) => {
    if (!["APPROVED", "REJECTED"].includes(decision)) return { ok: false, message: "Invalid decision" };
    if (decision === "REJECTED" && note.length < 3) return { ok: false, message: "Please give a reason for rejecting the return" };

    const item = order.items.find((i) => same(i._id, itemId));
    const request = item && (item.returns || []).find((r) => same(r._id, returnId));
    if (!request) return { ok: false, message: "Return request not found" };
    if (request.status !== "REQUESTED") return { ok: false, message: `This return was already ${request.status.toLowerCase()}` };

    const approved = decision === "APPROVED";
    // Refund = what was paid for those units (after offers AND their share of the coupon) plus the tax charged on them.
    // Shipping is not refunded.
    const refundAmount = approved ? unitsValue(order, item, request.quantity) : 0;

    const items = order.items.map((i) =>
        !same(i._id, itemId)
            ? i
            : {
                  ...i,
                  returns: i.returns.map((r) =>
                      !same(r._id, returnId) ? r : { ...r, status: decision, decidedAt: now, adminNote: note, refundAmount }
                  ),
              }
    );

    const set = { items };
    if (approved) {
        set.refundTotal = round2((order.refundTotal || 0) + refundAmount);

        // Every unit that was not cancelled is now back with the store -> the order counts as returned.
        const t = orderTotals({ items });
        if (t.ordered - t.cancelled === t.returnApproved) set.status = "RETURNED";
    }

    return {
        ok: true,
        set,
        restock: approved ? [{ product: item.product, quantity: request.quantity }] : [],
        // Approved returns are refunded to the customer's wallet (once - the key stops a second credit).
        refund: approved && refundAmount > 0 ? { amount: refundAmount, reason: "RETURN_APPROVED", key: `return:${returnId}` } : null,
        message: approved
            ? `Return approved. The items went back to stock and $${refundAmount.toFixed(2)} was refunded to the customer's wallet.`
            : "Return rejected",
    };
};

module.exports = { couponUnit, unitsValue, qtyState, orderTotals, displayStatus, itemCancelledQty, planCancel, planReturnRequest, planReturnDecision };
