const mongoose = require("mongoose");

/**
 * One document per offer.
 *   PRODUCT   discountPercent on one product
 *   CATEGORY  discountPercent on every product of one category
 *   REFERRAL  wallet rewards (referrerReward for the person who shared, refereeReward for the new customer)
 *
 * A product always sells at the LARGEST of: its own discount, its active product offer, its category's active offer.
 */
const offerSchema = new mongoose.Schema(
    {
        type: { type: String, enum: ["PRODUCT", "CATEGORY", "REFERRAL"], required: true, index: true },
        name: { type: String, required: true, trim: true },

        product: { type: mongoose.Schema.Types.ObjectId, ref: "Product", default: null },
        category: { type: mongoose.Schema.Types.ObjectId, ref: "Category", default: null },

        discountPercent: { type: Number, default: 0, min: 0, max: 90 },

        referrerReward: { type: Number, default: 0, min: 0 },
        refereeReward: { type: Number, default: 0, min: 0 },

        startsAt: { type: Date, default: null },
        endsAt: { type: Date, default: null },
        isActive: { type: Boolean, default: true },
    },
    { timestamps: true }
);

offerSchema.index({ type: 1, product: 1 });
offerSchema.index({ type: 1, category: 1 });

module.exports = mongoose.model("Offer", offerSchema);
