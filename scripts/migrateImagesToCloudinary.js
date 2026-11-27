/**
 * One-off migration: moves every image that is still stored on this server
 * (paths like "/uploads/products/abc.jpg" or "/uploads/avatars/xyz.png") to
 * Cloudinary and updates the database to the new URLs.
 *
 * Covers product images, user profile photos and the product-image snapshots
 * saved inside past orders. Safe to re-run: only "/uploads/..." paths are
 * touched. The local file is deleted once its database references are updated.
 *
 * Usage:
 *   node scripts/migrateImagesToCloudinary.js --dry-run     # list what would move
 *   node scripts/migrateImagesToCloudinary.js               # migrate
 *   node scripts/migrateImagesToCloudinary.js --keep-local  # migrate, keep local files
 */
const fs = require("fs");
const path = require("path");
const dotenv = require("dotenv");
dotenv.config({ path: path.join(__dirname, "..", ".env") });

const mongoose = require("mongoose");
const Product = require("../models/admin/productModel");
const User = require("../models/user/userModel");
const Order = require("../models/user/orderModel");
const { uploadBuffer, isCloudinaryConfigured, NOT_CONFIGURED_MESSAGE } = require("../utils/cloudinary");

const PUBLIC_DIR = path.join(__dirname, "..", "public");
const DRY_RUN = process.argv.includes("--dry-run");
const KEEP_LOCAL = process.argv.includes("--keep-local");

const isLocal = (value) => typeof value === "string" && value.startsWith("/uploads/");
const folderFor = (url) => (url.startsWith("/uploads/avatars/") ? "kiyara/avatars" : "kiyara/products");

const run = async () => {
    if (!DRY_RUN && !isCloudinaryConfigured()) throw new Error(NOT_CONFIGURED_MESSAGE);

    await mongoose.connect(process.env.MONGO_URI);

    const [productImages, avatars, orderImages] = await Promise.all([
        Product.distinct("images"),
        User.distinct("avatar"),
        Order.distinct("items.image"),
    ]);
    const urls = [...new Set([...productImages, ...avatars, ...orderImages].filter(isLocal))];

    console.log(`${urls.length} local image(s) found${DRY_RUN ? " (dry run - nothing will change)" : ""}`);

    let moved = 0;
    let skipped = 0;

    for (const oldUrl of urls) {
        const file = path.join(PUBLIC_DIR, oldUrl);

        // never read outside public/uploads, and skip files that are already gone
        if (!file.startsWith(path.join(PUBLIC_DIR, "uploads")) || !fs.existsSync(file)) {
            console.warn(`  skip (file missing): ${oldUrl}`);
            skipped++;
            continue;
        }

        if (DRY_RUN) {
            console.log(`  would move: ${oldUrl}`);
            continue;
        }

        try {
            const result = await uploadBuffer(fs.readFileSync(file), { folder: folderFor(oldUrl) });
            const newUrl = result.secure_url;

            await Product.updateMany({ images: oldUrl }, { $set: { "images.$[i]": newUrl } }, { arrayFilters: [{ i: oldUrl }] });
            await User.updateMany({ avatar: oldUrl }, { $set: { avatar: newUrl } });
            await Order.updateMany({ "items.image": oldUrl }, { $set: { "items.$[it].image": newUrl } }, { arrayFilters: [{ "it.image": oldUrl }] });

            if (!KEEP_LOCAL) fs.unlinkSync(file);
            console.log(`  moved: ${oldUrl} -> ${newUrl}`);
            moved++;
        } catch (error) {
            console.error(`  FAILED: ${oldUrl} - ${error.message}`);
            skipped++;
        }
    }

    console.log(`Done. Moved ${moved}, skipped ${skipped}.`);
    await mongoose.disconnect();
};

run().catch(async (error) => {
    console.error("Migration failed:", error.message);
    await mongoose.disconnect().catch(() => {});
    process.exit(1);
});
