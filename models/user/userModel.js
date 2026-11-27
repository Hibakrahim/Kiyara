const mongoose = require("mongoose");

const userSchema = new mongoose.Schema(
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

        email: {
            type: String,
            required: true,
            unique: true,
            lowercase: true,
            trim: true,
        },

        password: {
            type: String,
            default: null,
        },

        phone: {
            type: String,
            default: null,
        },

        dob: {
            type: Date,
            default: null,
        },

        authProvider: {
            type: String,
            enum: ["LOCAL", "GOOGLE"],
            default: "LOCAL",
        },

        googleId: {
            type: String,
            default: null,
        },

        isEmailVerified: {
            type: Boolean,
            default: false,
        },

        avatar: {
            type: String,
            default: "",
        },

        role: {
            type: String,
            enum: ["USER", "ADMIN"],
            default: "USER",
        },

        // Kept as a plain boolean (Active / Blocked only) - deliberately no
        // third "Inactive" state.
        isActive: {
            type: Boolean,
            default: true,
        },

        // The referral code THIS user was signed up with (if any).
        referredBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            default: null,
        },

        // THIS user's own shareable referral code, matched against
        // `referredBy` when someone else signs up with it.
        referralId: {
            type: String,
            unique: true,
            sparse: true,
        },

        // Secret token used in this user's invite LINK (/r/<token>); the referral code above is the typed alternative.
        referralToken: {
            type: String,
            unique: true,
            sparse: true,
        },

        lastLogin: {
            type: Date,
            default: null,
        },
    },
    {
        timestamps: true,
    }
);

userSchema.virtual("fullName").get(function () {
    return `${this.firstName} ${this.lastName}`.trim();
});

userSchema.set("toJSON", { virtuals: true });
userSchema.set("toObject", { virtuals: true });

const User = mongoose.model("User", userSchema);

module.exports = User;
