const { calculatePricing } = require("./pricingService");
const { evaluateCoupon } = require("./couponService");

/**
 * Prices the bag for checkout, with the coupon (if any) applied.
 * cartItems: view.items of getCartView (every one buyable).
 * Returns { pricing, coupon: { code, discount, label } | null, couponError }
 *   couponError is set when a coupon that was applied earlier is no longer valid (it is dropped).
 */
const priceCheckout = async (userId, cartItems, couponCode) => {
    const lines = cartItems.map((i) => ({ mrp: i.product.price, price: i.product.salePrice, quantity: i.quantity }));
    const base = calculatePricing(lines);

    if (!couponCode) return { pricing: base, coupon: null, couponError: null };

    const result = await evaluateCoupon(couponCode, userId, base.subtotal);
    if (!result.ok) return { pricing: base, coupon: null, couponError: result.message };

    const pricing = calculatePricing(lines, { couponDiscount: result.discount });
    return {
        pricing,
        coupon: {
            code: result.coupon.code,
            discount: pricing.couponDiscount,
            description: result.coupon.description || "",
        },
        couponError: null,
    };
};

module.exports = { priceCheckout };
