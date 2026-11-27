const mongoose = require("mongoose");
const Review = require("../../models/user/reviewModel");

const getReviewSummary = async (productId) => {
    const rows = await Review.aggregate([
        { $match: { product: new mongoose.Types.ObjectId(productId) } },
        { $group: { _id: "$rating", count: { $sum: 1 } } },
    ]);

    const distribution = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
    let count = 0;
    let sum = 0;
    rows.forEach((r) => {
        distribution[r._id] = r.count;
        count += r.count;
        sum += r._id * r.count;
    });

    return {
        count,
        average: count ? Math.round((sum / count) * 10) / 10 : 0,
        distribution,
    };
};

const getReviews = async (productId, limit = 10) =>
    Review.find({ product: productId })
        .populate("user", "firstName lastName")
        .sort({ createdAt: -1 })
        .limit(limit)
        .lean();

const getUserReview = async (productId, userId) => Review.findOne({ product: productId, user: userId }).lean();

const saveReview = async ({ productId, userId, rating, comment }) => {
    const stars = Number(rating);
    const text = String(comment || "").trim();

    if (!Number.isInteger(stars) || stars < 1 || stars > 5) {
        return { success: false, message: "Please choose a rating from 1 to 5 stars" };
    }
    if (text.length > 600) return { success: false, message: "Review can be at most 600 characters" };

    await Review.findOneAndUpdate(
        { product: productId, user: userId },
        { rating: stars, comment: text },
        { upsert: true, new: true, setDefaultsOnInsert: true }
    );
    return { success: true, message: "Thanks for your review!" };
};

module.exports = { getReviewSummary, getReviews, getUserReview, saveReview };
