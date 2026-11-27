const Order = require("../../models/user/orderModel");
const { ORDER_ID_PATTERN } = require("../../services/user/orderService");
const { confirmRazorpay, confirmPaypal, abandonPayment, retryPayment, isMethodAvailable } = require("../../services/user/paymentService");
const { getEnabledGateways, razorpayCurrency, paypalCurrency } = require("../../services/user/gatewayService");
const { getBalance } = require("../../services/user/walletService");
const { nextStepResponse } = require("./checkoutController");
const { getOrigin } = require("../../utils/origin");

// POST /payments/razorpay/verify - called by the browser after the Razorpay popup reports success
const verifyRazorpayController = async (req, res) => {
    try {
        const { orderId } = req.body;
        const result = await confirmRazorpay(req.session.userId, orderId, req.body);
        if (!result.success) return res.status(400).json({ success: false, message: result.message, redirect: `/orders/${orderId}/payment-failed` });
        return res.json({ success: true, redirect: `/orders/${orderId}/success` });
    } catch (error) {
        console.error("Razorpay Verify Error:", error);
        res.status(500).json({ success: false, message: "Something went wrong while confirming your payment" });
    }
};

// POST /payments/:orderId/abandon - popup closed or the gateway reported a failure
const abandonPaymentController = async (req, res) => {
    try {
        const reason = String(req.body.reason || "Payment was cancelled").slice(0, 150);
        const result = await abandonPayment(req.session.userId, req.params.orderId, reason);
        res.status(result.success ? 200 : 400).json({ ...result, redirect: `/orders/${req.params.orderId}/payment-failed` });
    } catch (error) {
        console.error("Abandon Payment Error:", error);
        res.status(500).json({ success: false, message: "Something went wrong" });
    }
};

// GET /payments/paypal/return?order=KIY-000001&token=<paypal order id>
const paypalReturnController = async (req, res) => {
    const orderId = String(req.query.order || "");
    try {
        const result = await confirmPaypal(req.session.userId, orderId, String(req.query.token || ""));
        return res.redirect(result.success ? `/orders/${orderId}/success` : `/orders/${orderId}/payment-failed`);
    } catch (error) {
        console.error("PayPal Return Error:", error);
        return res.redirect(ORDER_ID_PATTERN.test(orderId) ? `/orders/${orderId}/payment-failed` : "/orders");
    }
};

// GET /payments/paypal/cancel?order=KIY-000001
const paypalCancelController = async (req, res) => {
    const orderId = String(req.query.order || "");
    try {
        await abandonPayment(req.session.userId, orderId, "You cancelled the PayPal payment");
    } catch (error) {
        console.error("PayPal Cancel Error:", error);
    }
    res.redirect(ORDER_ID_PATTERN.test(orderId) ? `/orders/${orderId}/payment-failed` : "/orders");
};

// GET /orders/:orderId/payment-failed
const loadPaymentFailed = async (req, res) => {
    try {
        const { orderId } = req.params;
        if (!ORDER_ID_PATTERN.test(orderId)) return res.redirect("/orders");
        const order = await Order.findOne({ orderId, user: req.session.userId }).lean();
        if (!order) return res.redirect("/orders");

        if (order.paymentStatus === "PAID") return res.redirect(`/orders/${orderId}/success`);
        if (order.paymentStatus !== "FAILED") return res.redirect(`/orders/${orderId}`);

        res.render("user/payment-failed", {
            title: "Payment failed | KIYARA",
            order,
            canRetry: order.status === "PENDING",
            walletBalance: await getBalance(req.session.userId),
            gateways: getEnabledGateways(),
            currencies: { RAZORPAY: razorpayCurrency(), PAYPAL: paypalCurrency() },
        });
    } catch (error) {
        console.error("Payment Failed Page Error:", error);
        res.status(500).send("Something went wrong");
    }
};

// POST /orders/:orderId/retry-payment  { paymentMethod }
const retryPaymentController = async (req, res) => {
    try {
        const result = await retryPayment(req.session.userId, req.params.orderId, req.body.paymentMethod, { origin: getOrigin(req) });
        if (!result.success) return res.status(400).json({ success: false, message: result.message });
        res.json(nextStepResponse(result.orderId, result.next));
    } catch (error) {
        console.error("Retry Payment Error:", error);
        res.status(500).json({ success: false, message: "Something went wrong" });
    }
};

module.exports = {
    verifyRazorpayController,
    abandonPaymentController,
    paypalReturnController,
    paypalCancelController,
    loadPaymentFailed,
    retryPaymentController,
    isMethodAvailable,
};
