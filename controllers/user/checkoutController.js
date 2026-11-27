const { validateForCheckout } = require("../../services/user/cartService");
const { getAddresses } = require("../../services/user/addressService");
const { priceCheckout } = require("../../services/user/checkoutService");
const { getAvailableCoupons, couponLabel } = require("../../services/user/couponService");
const { placeOrder } = require("../../services/user/orderService");
const { startPayment, isMethodAvailable } = require("../../services/user/paymentService");
const { getEnabledGateways, razorpayCurrency, paypalCurrency } = require("../../services/user/gatewayService");
const { getBalance } = require("../../services/user/walletService");
const { validatePinCode } = require("../../helpers/pinCode");
const { redirectWithFlash, takeFlash } = require("../../utils/flash");
const { getOrigin } = require("../../utils/origin");

const saveSession = (req) => new Promise((resolve) => req.session.save(resolve));

/** What the browser does after an order was placed or a payment was started. */
const nextStepResponse = (orderId, next) => {
    if (next.type === "DONE") return { success: true, redirect: `/orders/${orderId}/success` };
    if (next.type === "RAZORPAY") return { success: true, gateway: "RAZORPAY", razorpay: next };
    if (next.type === "REDIRECT") return { success: true, redirect: next.url };
    return { success: true, redirect: `/orders/${orderId}/payment-failed` };
};

const loadCheckout = async (req, res) => {
    try {
        // Same server-side gate as before: unavailable / out-of-stock items block checkout.
        const check = await validateForCheckout(req.session.userId);
        if (!check.ok) {
            return res.redirect(`/cart?notice=${encodeURIComponent(check.message)}`);
        }

        const { addresses } = await getAddresses(req.session.userId);
        const flash = takeFlash(req);

        // An address with an invalid pin code cannot be used until it is corrected.
        const pinIssues = {};
        addresses.forEach((a) => {
            const issue = validatePinCode(a.pinCode, { state: a.state, country: a.country });
            if (issue) pinIssues[a._id.toString()] = issue;
        });
        const usable = addresses.filter((a) => !pinIssues[a._id.toString()]);

        // Default address is pre-selected; a previous choice survives a failed attempt.
        const defaultAddress = usable.find((a) => a.isDefault) || usable[0] || null;
        const selectedId = flash.addressId && usable.some((a) => a._id.toString() === flash.addressId)
            ? flash.addressId
            : defaultAddress && defaultAddress._id.toString();

        // A coupon applied earlier is re-checked every time; one that is no longer valid is dropped with a message.
        const priced = await priceCheckout(req.session.userId, check.view.items, req.session.couponCode);
        let couponError = flash.couponError || null;
        if (req.session.couponCode && !priced.coupon) {
            couponError = priced.couponError;
            delete req.session.couponCode;
        }

        const [walletBalance, availableCoupons] = await Promise.all([
            getBalance(req.session.userId),
            getAvailableCoupons(priced.pricing.subtotal),
        ]);

        res.render("user/checkout", {
            title: "Checkout | KIYARA",
            cart: check.view,
            addresses,
            pinIssues,
            selectedId,
            pricing: priced.pricing,
            coupon: priced.coupon,
            couponError,
            availableCoupons: availableCoupons.filter((c) => c.eligible),
            walletBalance,
            gateways: getEnabledGateways(),
            currencies: { RAZORPAY: razorpayCurrency(), PAYPAL: paypalCurrency() },
            selectedMethod: flash.paymentMethod || "COD",
            error: flash.error || null,
        });
    } catch (error) {
        console.error("Checkout Error:", error);
        res.status(500).send("Something went wrong");
    }
};

// POST /checkout/coupon  { code } - apply ONE coupon
const applyCouponController = async (req, res) => {
    try {
        if (req.session.couponCode) {
            return res.status(400).json({ success: false, message: `Coupon ${req.session.couponCode} is already applied. Remove it before applying another one.` });
        }

        const check = await validateForCheckout(req.session.userId);
        if (!check.ok) return res.status(400).json({ success: false, message: check.message });

        const priced = await priceCheckout(req.session.userId, check.view.items, req.body.code);
        if (!priced.coupon) return res.status(400).json({ success: false, message: priced.couponError || "That coupon could not be applied" });

        req.session.couponCode = priced.coupon.code;
        await saveSession(req);
        res.json({ success: true, message: `Coupon ${priced.coupon.code} applied - you save $${priced.coupon.discount.toFixed(2)}`, pricing: priced.pricing, coupon: priced.coupon });
    } catch (error) {
        console.error("Apply Coupon Error:", error);
        res.status(500).json({ success: false, message: "Something went wrong" });
    }
};

// DELETE /checkout/coupon
const removeCouponController = async (req, res) => {
    try {
        delete req.session.couponCode;
        await saveSession(req);

        const check = await validateForCheckout(req.session.userId);
        if (!check.ok) return res.json({ success: true, message: "Coupon removed" });

        const priced = await priceCheckout(req.session.userId, check.view.items, null);
        res.json({ success: true, message: "Coupon removed", pricing: priced.pricing, coupon: null });
    } catch (error) {
        console.error("Remove Coupon Error:", error);
        res.status(500).json({ success: false, message: "Something went wrong" });
    }
};

// POST /orders - place the order, then start the payment for the chosen method
const placeOrderController = async (req, res) => {
    const { addressId, paymentMethod } = req.body;
    try {
        if (["RAZORPAY", "PAYPAL"].includes(paymentMethod) && !isMethodAvailable(paymentMethod)) {
            return res.status(400).json({ success: false, message: "This payment method is not available right now" });
        }

        const result = await placeOrder(req.session.userId, { addressId, paymentMethod, couponCode: req.session.couponCode });

        if (!result.success) {
            if (result.couponInvalid) {
                delete req.session.couponCode;
                await saveSession(req);
            }
            if (result.cartIssue) return res.status(400).json({ success: false, redirect: `/cart?notice=${encodeURIComponent(result.message)}`, message: result.message });
            return res.status(400).json({ success: false, message: result.message });
        }

        delete req.session.couponCode; // one coupon, one order
        await saveSession(req);

        const next = await startPayment(result.order, { origin: getOrigin(req) });
        return res.json(nextStepResponse(result.order.orderId, next));
    } catch (error) {
        console.error("Place Order Error:", error);
        return res.status(500).json({ success: false, message: "Could not place your order. Please try again." });
    }
};

module.exports = { loadCheckout, placeOrderController, applyCouponController, removeCouponController, nextStepResponse };
