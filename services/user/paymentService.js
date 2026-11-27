const Order = require("../../models/user/orderModel");
const gateway = require("./gatewayService");
const { debitWallet, getBalance } = require("./walletService");
const { reserveStock, restockItems, updateOrderWithPlan, ORDER_ID_PATTERN, PAYMENT_METHODS } = require("./orderService");
const { planCancel, itemCancelledQty } = require("../../helpers/orderItems");
const { PAYMENT_PENDING_MINUTES } = require("../../config/constants");

const round2 = (n) => Math.round(n * 100) / 100;

/** The units of an order that are still billed (ordered - cancelled), as stock lines. */
const activeLines = (order) =>
    order.items
        .map((i) => ({ product: i.product, name: i.name, quantity: i.quantity - itemCancelledQty(i) }))
        .filter((l) => l.quantity > 0);

const isMethodAvailable = (method) => {
    if (!PAYMENT_METHODS.includes(method)) return false;
    if (method === "RAZORPAY" || method === "PAYPAL") return Boolean(gateway.getEnabledGateways()[method]);
    return true;
};

// ---------------------------------------------------------------------------
// Settling a payment (all changes are conditional updates, so a double callback can never double-apply)
// ---------------------------------------------------------------------------

/** Marks the order PAID. If its stock had been released (late payment), it is taken again; if that is impossible the order is cancelled and refunded. */
const markPaid = async (orderDbId, { paymentId = "" } = {}) => {
    const before = await Order.findOneAndUpdate(
        { _id: orderDbId, paymentStatus: { $in: ["PENDING", "FAILED"] } },
        { $set: { paymentStatus: "PAID", paidAt: new Date(), gatewayPaymentId: paymentId, paymentFailureReason: "" }, $inc: { __v: 1 } },
        { new: false }
    ).lean();
    if (!before) return { ok: true, alreadyPaid: true };

    if (before.stockReserved === false) {
        const reservation = await reserveStock(activeLines(before));
        if (reservation.ok) {
            await Order.updateOne({ _id: orderDbId }, { $set: { stockReserved: true }, $inc: { __v: 1 } });
        } else {
            // Paid, but the jewellery is gone: cancel and refund to the wallet (no stock to restore).
            await updateOrderWithPlan({ _id: orderDbId }, (o) =>
                planCancel(o, null, "Item went out of stock while the payment was being made", { by: "ADMIN", allowedStatuses: ["PENDING"] })
            );
            return { ok: true, cancelled: true, message: reservation.message };
        }
    }
    return { ok: true };
};

/** Marks an unpaid online order FAILED and puts its units back on the shelf (exactly once). */
const markPaymentFailed = async (orderDbId, reason) => {
    const before = await Order.findOneAndUpdate(
        { _id: orderDbId, paymentStatus: "PENDING", paymentMethod: { $ne: "COD" } },
        { $set: { paymentStatus: "FAILED", paymentFailureReason: String(reason || "Payment was not completed").slice(0, 200), stockReserved: false }, $inc: { __v: 1 } },
        { new: false }
    ).lean();

    if (before && before.stockReserved !== false) {
        try {
            await restockItems(activeLines(before));
        } catch (error) {
            console.error(`STOCK RESTORE FAILED after payment failure of ${before.orderId}:`, error.message);
        }
    }
    return Boolean(before);
};

// ---------------------------------------------------------------------------
// Starting a payment. Resolves one instruction for the browser:
//   { type: "DONE" }                       COD placed, or wallet paid
//   { type: "RAZORPAY", ...checkout data } open the Razorpay popup
//   { type: "REDIRECT", url }              send the customer to PayPal
//   { type: "FAILED", message }            show the failure page
// ---------------------------------------------------------------------------
const startPayment = async (order, { origin }) => {
    if (order.paymentMethod === "COD") return { type: "DONE" };

    const current = await Order.findOneAndUpdate({ _id: order._id }, { $inc: { paymentAttempts: 1 } }, { new: true }).lean();
    const attempt = current.paymentAttempts;

    const fail = async (message) => {
        await markPaymentFailed(order._id, message);
        return { type: "FAILED", message };
    };

    try {
        if (order.paymentMethod === "WALLET") {
            const result = await debitWallet(order.user, order.total, {
                reason: "PAYMENT",
                orderId: order.orderId,
                key: `pay:${order._id}:${attempt}`,
                description: `Payment for order ${order.orderId}`,
            });
            if (!result.success) return fail(result.message);
            await markPaid(order._id, { paymentId: `WALLET-${attempt}` });
            return { type: "DONE" };
        }

        if (order.paymentMethod === "RAZORPAY") {
            const rz = await gateway.createRazorpayOrder({ amount: order.total, receipt: `${order.orderId}-${attempt}` });
            await Order.updateOne({ _id: order._id }, { $set: { gatewayOrderId: rz.razorpayOrderId } });
            return {
                type: "RAZORPAY",
                orderId: order.orderId,
                key: rz.key,
                razorpayOrderId: rz.razorpayOrderId,
                amount: rz.amount,
                currency: rz.currency,
                name: "KIYARA JEWELS",
                description: `Order ${order.orderId}`,
                prefill: { name: order.customerName, email: order.customerEmail, contact: order.customerPhone },
            };
        }

        if (order.paymentMethod === "PAYPAL") {
            const pp = await gateway.createPaypalOrder({
                amount: order.total,
                orderId: order.orderId,
                returnUrl: `${origin}/payments/paypal/return?order=${order.orderId}`,
                cancelUrl: `${origin}/payments/paypal/cancel?order=${order.orderId}`,
            });
            await Order.updateOne({ _id: order._id }, { $set: { gatewayOrderId: pp.paypalOrderId } });
            return { type: "REDIRECT", url: pp.approveUrl };
        }
    } catch (error) {
        console.error(`Start payment error (${order.orderId}):`, error.message);
        return fail("We could not reach the payment provider. Please try again.");
    }
    return fail("This payment method is not available");
};

// ---------------------------------------------------------------------------
// Gateway callbacks
// ---------------------------------------------------------------------------
const findOwnOrder = (userId, orderId, method) => {
    if (!ORDER_ID_PATTERN.test(String(orderId))) return null;
    return Order.findOne({ orderId, user: userId, paymentMethod: method }).lean();
};

const confirmRazorpay = async (userId, orderId, body = {}) => {
    const order = await findOwnOrder(userId, orderId, "RAZORPAY");
    if (!order) return { success: false, message: "Order not found" };
    if (order.paymentStatus === "PAID") return { success: true };

    const { razorpay_order_id: rzOrder, razorpay_payment_id: rzPayment, razorpay_signature: rzSignature } = body;
    const valid =
        rzOrder === order.gatewayOrderId &&
        gateway.verifyRazorpaySignature({ orderId: rzOrder, paymentId: rzPayment, signature: rzSignature });

    if (!valid) {
        await markPaymentFailed(order._id, "Payment could not be verified");
        return { success: false, message: "We could not verify your payment" };
    }
    const result = await markPaid(order._id, { paymentId: rzPayment });
    return { success: true, cancelled: Boolean(result.cancelled), message: result.message };
};

const confirmPaypal = async (userId, orderId, paypalOrderId) => {
    const order = await findOwnOrder(userId, orderId, "PAYPAL");
    if (!order) return { success: false, message: "Order not found" };
    if (order.paymentStatus === "PAID") return { success: true };

    if (!paypalOrderId || paypalOrderId !== order.gatewayOrderId) {
        await markPaymentFailed(order._id, "PayPal payment could not be matched to this order");
        return { success: false, message: "We could not match this PayPal payment" };
    }

    let capture;
    try {
        capture = await gateway.capturePaypalOrder(paypalOrderId);
    } catch (error) {
        console.error("PayPal capture error:", error.message);
        capture = { ok: false, message: "PayPal could not be reached" };
    }

    // The captured amount must be exactly what the order costs.
    if (!capture.ok || round2(capture.amount) !== round2(order.total) || capture.currency !== gateway.paypalCurrency()) {
        await markPaymentFailed(order._id, capture.message || "PayPal payment did not match the order");
        return { success: false, message: capture.message || "PayPal payment could not be completed" };
    }
    const result = await markPaid(order._id, { paymentId: capture.paymentId });
    return { success: true, cancelled: Boolean(result.cancelled), message: result.message };
};

/** The customer closed the popup, pressed cancel on PayPal, or the gateway reported a failure. */
const abandonPayment = async (userId, orderId, reason) => {
    if (!ORDER_ID_PATTERN.test(String(orderId))) return { success: false, message: "Order not found" };
    const order = await Order.findOne({ orderId, user: userId }).lean();
    if (!order) return { success: false, message: "Order not found" };
    await markPaymentFailed(order._id, reason);
    return { success: true };
};

// ---------------------------------------------------------------------------
// Retry a failed payment (from the failure page or the order page)
// ---------------------------------------------------------------------------
const retryPayment = async (userId, orderId, method, { origin }) => {
    if (!isMethodAvailable(method)) return { success: false, message: "Please choose an available payment method" };
    if (!ORDER_ID_PATTERN.test(String(orderId))) return { success: false, message: "Order not found" };

    const order = await Order.findOne({ orderId, user: userId }).lean();
    if (!order) return { success: false, message: "Order not found" };
    if (order.status !== "PENDING" || order.paymentStatus !== "FAILED") {
        return { success: false, message: "This order does not need a new payment" };
    }
    if (method === "WALLET" && (await getBalance(userId)) < order.total) {
        return { success: false, message: "Your wallet balance is not enough for this order" };
    }

    // Claim the retry first: two taps can never start two payments.
    const claimed = await Order.findOneAndUpdate(
        { _id: order._id, paymentStatus: "FAILED", stockReserved: false },
        { $set: { paymentStatus: "PENDING", paymentMethod: method, paymentFailureReason: "" }, $inc: { __v: 1 } },
        { new: true }
    ).lean();
    if (!claimed) return { success: false, message: "A payment for this order has already been started" };

    // The units were released when the payment failed: take them again (they may be gone by now).
    const reservation = await reserveStock(activeLines(claimed));
    if (!reservation.ok) {
        await Order.updateOne(
            { _id: order._id },
            { $set: { paymentStatus: "FAILED", stockReserved: false, paymentFailureReason: reservation.message }, $inc: { __v: 1 } }
        );
        return { success: false, message: reservation.message };
    }
    await Order.updateOne({ _id: order._id }, { $set: { stockReserved: true }, $inc: { __v: 1 } });

    const fresh = await Order.findById(order._id).lean();
    const next = await startPayment(fresh, { origin });
    return { success: true, orderId: order.orderId, next };
};

/** Online payments left half-way (browser closed, no callback) are failed after a while so their stock is freed. */
const sweepStalePayments = async () => {
    const cutoff = new Date(Date.now() - PAYMENT_PENDING_MINUTES * 60 * 1000);
    const stale = await Order.find({
        paymentMethod: { $in: ["RAZORPAY", "PAYPAL"] },
        paymentStatus: "PENDING",
        status: "PENDING",
        updatedAt: { $lt: cutoff },
    })
        .select("_id")
        .limit(100)
        .lean();

    for (const o of stale) await markPaymentFailed(o._id, "Payment was not completed in time");
    return stale.length;
};

module.exports = {
    isMethodAvailable,
    startPayment,
    confirmRazorpay,
    confirmPaypal,
    abandonPayment,
    retryPayment,
    sweepStalePayments,
    markPaid,
    markPaymentFailed,
};
