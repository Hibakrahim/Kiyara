/**
 * One-off migration for orders placed BEFORE per-quantity cancel / return existed:
 *  - an item with status CANCELLED gets cancelledQty = its quantity
 *  - an order in the old whole-order RETURN_REQUESTED status becomes DELIVERED, and each item that was
 *    not cancelled gets one pending return request for its full quantity (with the customer's original reason),
 *    so the admin can approve / reject it with the new per-request buttons.
 * Safe to re-run: only documents that still need it are touched.
 *
 * Usage: npm run migrate-orders     (or: node scripts/migrateOrdersToQuantityModel.js)
 */
const path = require("path");
const dotenv = require("dotenv");
dotenv.config({ path: path.join(__dirname, "..", ".env") });

const mongoose = require("mongoose");
const Order = require("../models/user/orderModel");

const run = async () => {
    await mongoose.connect(process.env.MONGO_URI);

    let fixedItems = 0;
    let convertedReturns = 0;

    const cursor = Order.find({
        $or: [{ status: "RETURN_REQUESTED" }, { items: { $elemMatch: { status: "CANCELLED", cancelledQty: { $in: [0, null] } } } }],
    }).cursor();

    for await (const order of cursor) {
        for (const item of order.items) {
            if (item.status === "CANCELLED" && !item.cancelledQty) {
                item.cancelledQty = item.quantity;
                fixedItems++;
            }
        }

        if (order.status === "RETURN_REQUESTED") {
            for (const item of order.items) {
                if (item.status === "CANCELLED" || (item.returns && item.returns.length)) continue;
                item.returns.push({
                    quantity: item.quantity,
                    reason: order.returnReason || "Return requested",
                    status: "REQUESTED",
                    requestedAt: order.returnRequestedAt || order.updatedAt || new Date(),
                });
            }
            order.status = "DELIVERED";
            convertedReturns++;
        }

        await order.save();
    }

    console.log(`Done. Items fixed: ${fixedItems}. Whole-order returns converted: ${convertedReturns}.`);
    await mongoose.disconnect();
};

run().catch(async (error) => {
    console.error("Migration failed:", error.message);
    await mongoose.disconnect().catch(() => {});
    process.exit(1);
});
