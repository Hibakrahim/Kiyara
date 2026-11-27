const mongoose = require("mongoose");

const couponSchema = new mongoose.Schema(
    {
        code: { type: String, required: true, unique: true, uppercase: true, trim: true },
        description: { type: String, default: "" },
        discountType: { type: String, enum: ["PERCENT", "FLAT"], required: true },
        discountValue: { type: Number, required: true, min: 0 },
        maxDiscount: { type: Number, default: null }, // cap for PERCENT coupons
        minPurchase: { type: Number, default: 0 },
        startsAt: { type: Date, default: null },
        expiresAt: { type: Date, default: null },
        usageLimit: { type: Number, default: null }, // total uses across all customers (null = unlimited)
        perUserLimit: { type: Number, default: 1 }, // times ONE customer may use it
        isActive: { type: Boolean, default: true },
    },
    { timestamps: true }
);

module.exports = mongoose.model("Coupon", couponSchema);
