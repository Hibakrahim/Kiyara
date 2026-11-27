const mongoose = require("mongoose");

const addressSchema = new mongoose.Schema(
    {
        firstName: {
            type: String,
            required: true,
            trim: true,
        },

        lastName: {
            type: String,
            required: true,
            trim: true,
        },

        addressLine1: {
            type: String,
            required: true,
            trim: true,
        },

        addressLine2: {
            type: String,
            trim: true,
            default: "",
        },

        phone: {
            type: String,
            required: true,
            trim: true,
        },

        // Same rule as helpers/pinCode.js (6 digits, no leading 0); the state/country
        // cross-check is done in the controller layer where all fields are known.
        pinCode: {
            type: String,
            required: true,
            trim: true,
            match: [/^[1-9][0-9]{5}$/, "Pin code must be 6 digits and cannot start with 0"],
        },

        city: {
            type: String,
            required: true,
            trim: true,
        },

        state: {
            type: String,
            required: true,
            trim: true,
        },

        country: {
            type: String,
            required: true,
            trim: true,
        },

        // Free-text label the user gives the address (e.g. "Home",
        // "Office") - shown as an uppercase badge on the addresses page,
        // matching the Figma design.
        addressName: {
            type: String,
            trim: true,
            default: "",
        },

        isDefault: {
            type: Boolean,
            default: false,
        },

        userId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
        },
    },
    {
        timestamps: true,
    }
);

const Address = mongoose.model("Address", addressSchema);

module.exports = Address;
