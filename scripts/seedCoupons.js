/**
 * Idempotent: creates (or refreshes) a few sample coupons so the
 * "Available offers" box on the product details page has data.
 *
 * Usage:  node scripts/seedCoupons.js
 */
const path = require("path");
const dotenv = require("dotenv");
dotenv.config({ path: path.join(__dirname, "..", ".env") });

const mongoose = require("mongoose");
const Coupon = require("../models/user/couponModel");

const COUPONS = [
    { code: "WELCOME10", description: "On your first order", discountType: "PERCENT", discountValue: 10, maxDiscount: 200, minPurchase: 300 },
    { code: "KIYARA500", description: "On orders above $2,000", discountType: "FLAT", discountValue: 500, minPurchase: 2000 },
    { code: "GOLD5", description: "Festive offer", discountType: "PERCENT", discountValue: 5, maxDiscount: 150, minPurchase: 0 },
];

const run = async () => {
    await mongoose.connect(process.env.MONGO_URI);
    for (const c of COUPONS) {
        await Coupon.findOneAndUpdate({ code: c.code }, { ...c, isActive: true, expiresAt: null }, { upsert: true, new: true, setDefaultsOnInsert: true });
        console.log(`Coupon ready: ${c.code}`);
    }
    await mongoose.disconnect();
};

run().catch((err) => {
    console.error("Seeding coupons failed:", err.message);
    process.exit(1);
});
