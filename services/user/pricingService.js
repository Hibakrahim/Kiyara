const { TAX_RATE_PERCENT, FREE_SHIPPING_THRESHOLD, SHIPPING_CHARGE } = require("../../config/constants");

const round2 = (n) => Math.round(n * 100) / 100;

/**
 * One place for the checkout maths, used for the checkout page, the order
 * that gets saved, and recalculation after a cancellation.
 *
 * lines: [{ mrp, price, quantity, couponUnit? }]   price = unit price after the product / category offer
 *   mrpTotal        what it would cost at regular price
 *   discount        mrpTotal - subtotal (product and category offers)
 *   subtotal        sum of price * quantity
 *   couponDiscount  coupon deduction (given in options.couponDiscount at checkout, or rebuilt from
 *                   each line's couponUnit when an order is recalculated after a cancellation)
 *   tax             TAX_RATE_PERCENT of (subtotal - couponDiscount)
 *   shipping        free above the threshold, flat charge below (0 for an empty order)
 *   total           subtotal - couponDiscount + tax + shipping
 */
const calculatePricing = (lines, { shippingOverride, couponDiscount } = {}) => {
    const mrpTotal = round2(lines.reduce((sum, l) => sum + l.mrp * l.quantity, 0));
    const subtotal = round2(lines.reduce((sum, l) => sum + l.price * l.quantity, 0));
    const discount = round2(mrpTotal - subtotal);

    const rawCoupon =
        couponDiscount !== undefined
            ? couponDiscount
            : lines.reduce((sum, l) => sum + (l.couponUnit || 0) * l.quantity, 0);
    const coupon = round2(Math.min(Math.max(0, rawCoupon), subtotal)); // a coupon can never push the price below zero

    const tax = round2(((subtotal - coupon) * TAX_RATE_PERCENT) / 100);

    let shipping;
    if (lines.length === 0) shipping = 0;
    else if (shippingOverride !== undefined) shipping = shippingOverride;
    else shipping = subtotal >= FREE_SHIPPING_THRESHOLD ? 0 : SHIPPING_CHARGE;

    return {
        mrpTotal,
        discount,
        couponDiscount: coupon,
        subtotal,
        taxRate: TAX_RATE_PERCENT,
        tax,
        shipping,
        total: round2(subtotal - coupon + tax + shipping),
    };
};

/**
 * Splits one coupon amount across the order lines in proportion to what each line costs, so every
 * unit carries its fair share. Returns the share for each line (whole line, all its units); the
 * last line takes the rounding remainder so the shares add up exactly.
 */
const allocateCoupon = (lines, couponTotal) => {
    const lineTotals = lines.map((l) => l.price * l.quantity);
    const subtotal = lineTotals.reduce((a, b) => a + b, 0);
    if (!couponTotal || subtotal <= 0) return lines.map(() => 0);

    let given = 0;
    return lines.map((l, i) => {
        if (i === lines.length - 1) return round2(Math.max(0, couponTotal - given));
        const share = round2((couponTotal * lineTotals[i]) / subtotal);
        given += share;
        return share;
    });
};

module.exports = { calculatePricing, allocateCoupon, round2 };
