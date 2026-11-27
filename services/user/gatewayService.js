/**
 * Talks to the payment gateways. No SDK is needed: Razorpay and PayPal both expose a plain REST API,
 * so this uses Node's built-in fetch and crypto (Node 18+).
 *
 * Which gateways are offered at checkout depends on the keys in .env:
 *   RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET     -> Razorpay
 *   PAYPAL_CLIENT_ID / PAYPAL_CLIENT_SECRET   -> PayPal (the multi-gateway add-on)
 */
const crypto = require("crypto");

const round2 = (n) => Math.round(n * 100) / 100;

const razorpayCurrency = () => (process.env.RAZORPAY_CURRENCY || "INR").toUpperCase();
const paypalCurrency = () => (process.env.PAYPAL_CURRENCY || "USD").toUpperCase();

const isRazorpayConfigured = () => Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET);
const isPaypalConfigured = () => Boolean(process.env.PAYPAL_CLIENT_ID && process.env.PAYPAL_CLIENT_SECRET);

/** Online payment methods that can actually be used right now. */
const getEnabledGateways = () => ({
    RAZORPAY: isRazorpayConfigured(),
    PAYPAL: isPaypalConfigured(),
});

const withTimeout = async (url, options, ms = 15000) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), ms);
    try {
        return await fetch(url, { ...options, signal: controller.signal });
    } finally {
        clearTimeout(timer);
    }
};

// ---------------------------------------------------------------------------
// Razorpay
// ---------------------------------------------------------------------------
const razorpayAuth = () =>
    "Basic " + Buffer.from(`${process.env.RAZORPAY_KEY_ID}:${process.env.RAZORPAY_KEY_SECRET}`).toString("base64");

/** Creates a Razorpay order for the amount (major currency units, e.g. 1499.50). */
const createRazorpayOrder = async ({ amount, receipt }) => {
    if (!isRazorpayConfigured()) throw new Error("Razorpay is not configured");

    const response = await withTimeout("https://api.razorpay.com/v1/orders", {
        method: "POST",
        headers: { Authorization: razorpayAuth(), "Content-Type": "application/json" },
        body: JSON.stringify({
            amount: Math.round(round2(amount) * 100), // smallest unit (paise / cents)
            currency: razorpayCurrency(),
            receipt: String(receipt).slice(0, 40),
        }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.id) {
        throw new Error((data.error && data.error.description) || `Razorpay order failed (${response.status})`);
    }
    return {
        key: process.env.RAZORPAY_KEY_ID,
        razorpayOrderId: data.id,
        amount: data.amount,
        currency: data.currency,
    };
};

/** Razorpay signs "<order_id>|<payment_id>" with the key secret. */
const verifyRazorpaySignature = ({ orderId, paymentId, signature }) => {
    if (!isRazorpayConfigured() || !orderId || !paymentId || !signature) return false;
    const expected = crypto
        .createHmac("sha256", process.env.RAZORPAY_KEY_SECRET)
        .update(`${orderId}|${paymentId}`)
        .digest("hex");

    const a = Buffer.from(expected);
    const b = Buffer.from(String(signature));
    return a.length === b.length && crypto.timingSafeEqual(a, b);
};

// ---------------------------------------------------------------------------
// PayPal
// ---------------------------------------------------------------------------
const paypalBase = () =>
    (process.env.PAYPAL_MODE || "sandbox").toLowerCase() === "live" ? "https://api-m.paypal.com" : "https://api-m.sandbox.paypal.com";

const paypalToken = async () => {
    const basic = Buffer.from(`${process.env.PAYPAL_CLIENT_ID}:${process.env.PAYPAL_CLIENT_SECRET}`).toString("base64");
    const response = await withTimeout(`${paypalBase()}/v1/oauth2/token`, {
        method: "POST",
        headers: { Authorization: `Basic ${basic}`, "Content-Type": "application/x-www-form-urlencoded" },
        body: "grant_type=client_credentials",
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.access_token) throw new Error("Could not connect to PayPal");
    return data.access_token;
};

/** Creates a PayPal order and returns the page the customer must approve it on. */
const createPaypalOrder = async ({ amount, orderId, returnUrl, cancelUrl }) => {
    if (!isPaypalConfigured()) throw new Error("PayPal is not configured");
    const token = await paypalToken();

    const response = await withTimeout(`${paypalBase()}/v2/checkout/orders`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({
            intent: "CAPTURE",
            purchase_units: [
                {
                    reference_id: orderId,
                    description: `KIYARA order ${orderId}`,
                    amount: { currency_code: paypalCurrency(), value: round2(amount).toFixed(2) },
                },
            ],
            payment_source: {
                paypal: {
                    experience_context: {
                        brand_name: "KIYARA JEWELS",
                        user_action: "PAY_NOW",
                        shipping_preference: "NO_SHIPPING",
                        return_url: returnUrl,
                        cancel_url: cancelUrl,
                    },
                },
            },
        }),
    });
    const data = await response.json().catch(() => ({}));
    const link = (data.links || []).find((l) => l.rel === "payer-action" || l.rel === "approve");
    if (!response.ok || !data.id || !link) throw new Error(data.message || `PayPal order failed (${response.status})`);

    return { paypalOrderId: data.id, approveUrl: link.href };
};

/** Captures an approved PayPal order. Resolves { ok, paymentId, amount, currency } or { ok: false, message }. */
const capturePaypalOrder = async (paypalOrderId) => {
    if (!isPaypalConfigured()) return { ok: false, message: "PayPal is not configured" };
    const token = await paypalToken();

    const response = await withTimeout(`${paypalBase()}/v2/checkout/orders/${encodeURIComponent(paypalOrderId)}/capture`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    });
    const data = await response.json().catch(() => ({}));
    const capture = data.purchase_units && data.purchase_units[0] && data.purchase_units[0].payments && data.purchase_units[0].payments.captures && data.purchase_units[0].payments.captures[0];

    if (!response.ok || data.status !== "COMPLETED" || !capture || capture.status !== "COMPLETED") {
        return { ok: false, message: data.message || "PayPal did not complete the payment" };
    }
    return { ok: true, paymentId: capture.id, amount: Number(capture.amount.value), currency: capture.amount.currency_code };
};

module.exports = {
    getEnabledGateways,
    razorpayCurrency,
    paypalCurrency,
    createRazorpayOrder,
    verifyRazorpaySignature,
    createPaypalOrder,
    capturePaypalOrder,
};
