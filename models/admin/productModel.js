const mongoose = require("mongoose");

const productSchema = new mongoose.Schema(
    {
        name: { type: String, required: true, trim: true },
        description: { type: String, required: true, trim: true },

        // One bullet per entry, shown as "Product highlights" on the details page.
        highlights: { type: [String], default: [] },

        category: { type: mongoose.Schema.Types.ObjectId, ref: "Category", required: true },
        brand: { type: String, trim: true, default: "" },

        // price = regular (MRP) price.
        //   manualDiscountPercent  the discount typed into the product form
        //   offerPercent           best ACTIVE offer from the offer module (product offer or category offer)
        //   discountPercent        the discount actually applied = the LARGER of the two (everything reads this one)
        // salePrice is derived and stored so the DB can sort/filter on it.
        price: { type: Number, required: true, min: 0 },
        manualDiscountPercent: { type: Number, default: null, min: 0, max: 90 },
        offerPercent: { type: Number, default: 0, min: 0, max: 90 },
        offerSource: { type: String, enum: ["", "PRODUCT_OFFER", "CATEGORY_OFFER"], default: "" },
        discountPercent: { type: Number, default: 0, min: 0, max: 90 },
        salePrice: { type: Number, default: 0, min: 0 },

        stock: { type: Number, required: true, min: 0, default: 0 },

        images: { type: [String], default: [] },

        // false = blocked / unlisted: hidden from the storefront everywhere.
        isListed: { type: Boolean, default: true },

        // Soft delete.
        isDeleted: { type: Boolean, default: false },
        deletedAt: { type: Date, default: null },
    },
    { timestamps: true }
);

productSchema.pre("validate", function (next) {
    // Products saved before offers existed only had discountPercent: that was their own discount.
    if (this.manualDiscountPercent === null || this.manualDiscountPercent === undefined) {
        this.manualDiscountPercent = Number(this.discountPercent) || 0;
    }
    const manual = Number(this.manualDiscountPercent) || 0;
    const offer = Number(this.offerPercent) || 0;
    this.discountPercent = Math.max(manual, offer); // the largest discount wins
    this.salePrice = Math.round(this.price * (1 - this.discountPercent / 100) * 100) / 100;
    next();
});

productSchema.index({ isDeleted: 1, isListed: 1, category: 1, salePrice: 1 });
productSchema.index({ createdAt: -1 });

module.exports = mongoose.model("Product", productSchema);
