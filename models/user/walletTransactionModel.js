const mongoose = require("mongoose");

const walletTransactionSchema = new mongoose.Schema(
    {
        user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
        type: { type: String, enum: ["CREDIT", "DEBIT"], required: true },
        amount: { type: Number, required: true, min: 0.01 },
        reason: {
            type: String,
            enum: ["ORDER_CANCELLED", "RETURN_APPROVED", "PAYMENT", "REFERRAL_REWARD", "ADJUSTMENT"],
            required: true,
        },
        description: { type: String, default: "" },
        orderId: { type: String, default: "" }, // human-friendly KIY-000001, when the transaction belongs to an order
        balanceAfter: { type: Number, default: null },

        // Guards against the same refund / payment being applied twice (unique when present).
        idempotencyKey: { type: String, default: undefined },
    },
    { timestamps: true }
);

walletTransactionSchema.index({ idempotencyKey: 1 }, { unique: true, sparse: true });
walletTransactionSchema.index({ user: 1, createdAt: -1 });

module.exports = mongoose.model("WalletTransaction", walletTransactionSchema);
