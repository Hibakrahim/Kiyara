const mongoose = require("mongoose");

const categorySchema = new mongoose.Schema(
    {
        name: { type: String, required: true, trim: true },
        description: { type: String, trim: true, default: "" },

        // Admin can list/unlist a category. An unlisted (or deleted) category
        // hides all of its products from the storefront.
        isListed: { type: Boolean, default: true },

        // Soft delete: the document stays in MongoDB, it just disappears.
        isDeleted: { type: Boolean, default: false },
        deletedAt: { type: Date, default: null },
    },
    { timestamps: true }
);

// Names are unique (case-insensitive) among categories that are NOT deleted,
// so a soft-deleted "Rings" never blocks creating a new "Rings".
categorySchema.index(
    { name: 1 },
    {
        unique: true,
        collation: { locale: "en", strength: 2 },
        partialFilterExpression: { isDeleted: false },
    }
);

module.exports = mongoose.model("Category", categorySchema);
