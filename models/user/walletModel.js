const mongoose = require("mongoose");

// One wallet per customer. `balance` is only ever changed with atomic $inc updates (see services/user/walletService.js).
const walletSchema = new mongoose.Schema(
    {
        user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, unique: true },
        balance: { type: Number, default: 0, min: 0 },
    },
    { timestamps: true }
);

module.exports = mongoose.model("Wallet", walletSchema);
