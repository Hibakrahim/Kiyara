const mongoose = require("mongoose");

const wholeNumber = { validator: Number.isInteger, message: "{PATH} must be a whole number" };

// One return request = some units of ONE order item, decided by the admin.
const returnRequestSchema = new mongoose.Schema({
    quantity: { type: Number, required: true, min: 1, validate: wholeNumber },
    reason: { type: String, required: true },
    status: { type: String, enum: ["REQUESTED", "APPROVED", "REJECTED"], default: "REQUESTED" },
    requestedAt: { type: Date, default: Date.now },
    decidedAt: { type: Date, default: null },
    adminNote: { type: String, default: "" },
    refundAmount: { type: Number, default: 0 }, // set when approved: price of those units + their tax
});

const cancellationSchema = new mongoose.Schema(
    {
        quantity: { type: Number, required: true, min: 1, validate: wholeNumber },
        reason: { type: String, default: "" },
        by: { type: String, enum: ["CUSTOMER", "ADMIN"], default: "CUSTOMER" },
        cancelledAt: { type: Date, default: Date.now },
    },
    { _id: false }
);

const orderItemSchema = new mongoose.Schema({
    product: { type: mongoose.Schema.Types.ObjectId, ref: "Product", required: true },

    // Snapshot at purchase time: later price/name/image edits never change past orders.
    name: { type: String, required: true },
    image: { type: String, default: "" },
    brand: { type: String, default: "" },
    mrp: { type: Number, required: true },
    price: { type: Number, required: true }, // unit price actually paid (after product discount)
    discountPercent: { type: Number, default: 0 },
    quantity: { type: Number, required: true, min: 1, validate: wholeNumber }, // units ORDERED - never changes

    // This line's share of the order coupon for ALL ordered units (0 when no coupon was used).
    // Cancel / return maths uses couponDiscount / quantity per unit, so a refund never gives back
    // more than the customer actually paid.
    couponDiscount: { type: Number, default: 0, min: 0 },
    category: { type: mongoose.Schema.Types.ObjectId, ref: "Category", default: null }, // snapshot, for the category sales ranking

    // Units cancelled so far (0..quantity). status becomes CANCELLED once all of them are.
    cancelledQty: {
        type: Number,
        default: 0,
        min: 0,
        validate: [
            wholeNumber,
            {
                validator: function (v) {
                    return v <= this.quantity;
                },
                message: "Cancelled quantity cannot be more than the ordered quantity",
            },
        ],
    },
    status: { type: String, enum: ["ACTIVE", "CANCELLED"], default: "ACTIVE" },
    cancelReason: { type: String, default: "" }, // reason of the latest cancellation
    cancelledAt: { type: Date, default: null },
    cancellations: { type: [cancellationSchema], default: [] },

    returns: { type: [returnRequestSchema], default: [] },
});

const orderSchema = new mongoose.Schema(
    {
        // Human-friendly, unique, sequential: KIY-000001, KIY-000002 ...
        orderId: { type: String, required: true, unique: true },

        user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
        customerName: { type: String, required: true },
        customerEmail: { type: String, default: "" },
        customerPhone: { type: String, default: "" },

        items: [orderItemSchema],

        address: {
            name: String,
            phone: String,
            addressLine1: String,
            addressLine2: String,
            city: String,
            state: String,
            pinCode: String,
            country: String,
        },

        paymentMethod: { type: String, enum: ["COD", "RAZORPAY", "PAYPAL", "WALLET"], default: "COD" },
        paymentStatus: { type: String, enum: ["PENDING", "PAID", "FAILED"], default: "PENDING" },
        paymentFailureReason: { type: String, default: "" },
        paymentAttempts: { type: Number, default: 0 }, // incremented every time a payment is started (first try and retries)
        gatewayOrderId: { type: String, default: "" }, // Razorpay order id / PayPal order id of the latest attempt
        gatewayPaymentId: { type: String, default: "" },
        paidAt: { type: Date, default: null },

        // false while the units of a FAILED online payment are back on the shelf (they are reserved again on retry).
        stockReserved: { type: Boolean, default: true },

        // Coupon used on this order (one coupon per order).
        couponCode: { type: String, default: "" },
        couponDiscount: { type: Number, default: 0 },

        // Totals are for the units still billed (ordered - cancelled) and are recalculated on cancellation.
        // Approved returns do not change them; see refundTotal.
        mrpTotal: { type: Number, required: true },
        discount: { type: Number, required: true },
        subtotal: { type: Number, required: true },
        taxRate: { type: Number, default: 0 },
        tax: { type: Number, required: true },
        shipping: { type: Number, required: true },
        total: { type: Number, required: true },

        status: {
            type: String,
            enum: ["PENDING", "SHIPPED", "OUT_FOR_DELIVERY", "DELIVERED", "CANCELLED", "RETURN_REQUESTED", "RETURNED"],
            default: "PENDING",
            index: true,
        },

        cancelReason: { type: String, default: "" },
        cancelledAt: { type: Date, default: null },

        // Legacy whole-order return fields (orders placed before per-item returns). Run `npm run migrate-orders` once.
        returnReason: { type: String, default: "" },
        returnRequestedAt: { type: Date, default: null },

        // Total money refunded through approved returns (price + tax of the returned units).
        refundTotal: { type: Number, default: 0 },
        // Money refunded straight to the wallet when a PAID order (or part of it) was cancelled.
        cancelRefundTotal: { type: Number, default: 0 },

        deliveredAt: { type: Date, default: null },
    },
    { timestamps: true }
);

orderSchema.index({ createdAt: -1 });

module.exports = mongoose.model("Order", orderSchema);
