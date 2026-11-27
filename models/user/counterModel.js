const mongoose = require("mongoose");

// Atomic sequence generator (used for the order number).
const counterSchema = new mongoose.Schema({
    _id: { type: String, required: true },
    seq: { type: Number, default: 0 },
});

module.exports = mongoose.model("Counter", counterSchema);
