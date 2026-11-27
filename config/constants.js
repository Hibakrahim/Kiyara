/**
 * Central place for the business limits used across admin and user side,
 * so a rule is changed once and applies everywhere.
 */
module.exports = {
    // Cart
    MAX_QTY_PER_PRODUCT: 5, // most units of one product a customer may hold in the cart
    LOW_STOCK_THRESHOLD: 5, // "Only N left" label appears at or below this

    // Product images
    PRODUCT_MIN_IMAGES: 3,
    PRODUCT_MAX_IMAGES: 6,
    PRODUCT_IMAGE_MAX_BYTES: 5 * 1024 * 1024, // 5MB per image (after client-side crop/resize)

    // Pagination
    ADMIN_PAGE_SIZE: 8,
    STORE_PAGE_SIZE: 8,
    ORDERS_PAGE_SIZE: 5,

    // Checkout pricing (set TAX_RATE_PERCENT to 0 to hide tax completely)
    TAX_RATE_PERCENT: 3,
    FREE_SHIPPING_THRESHOLD: 500, // matches the "free shipping over $500" announcement bar
    SHIPPING_CHARGE: 15,

    // Orders
    ORDER_ID_PREFIX: "KIY",
    CANCEL_REASON_MAX: 300,
    RETURN_REASON_MAX: 300,
    RETURN_REASON_MIN: 5,

    // Payments
    PAYMENT_PENDING_MINUTES: 30, // an online payment that is not completed within this time is marked failed and its stock released
    WALLET_PAGE_SIZE: 8,
    COUPON_PAGE_SIZE: 8,
    REPORT_PAGE_SIZE: 10,
};
