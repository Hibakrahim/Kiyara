const mongoose = require("mongoose");
const Offer = require("../../models/admin/offerModel");
const Product = require("../../models/admin/productModel");
const Category = require("../../models/admin/categoryModel");

const round2 = (n) => Math.round(n * 100) / 100;
const blank = (v) => v === undefined || v === null || String(v).trim() === "";
const PAGE_SIZE = 8;

const activeFilter = () => {
    const now = new Date();
    return {
        isActive: true,
        $and: [
            { $or: [{ startsAt: null }, { startsAt: { $lte: now } }] },
            { $or: [{ endsAt: null }, { endsAt: { $gt: now } }] },
        ],
    };
};

/**
 * Recomputes the selling price of products from the offers that are active right now.
 *   applied discount = the LARGEST of  the product's own discount,  its product offer,  its category offer
 * Run after every offer change, and every few minutes (see app.js) so offers start and expire on time.
 * productIds: limit the work to some products (omit for all).
 */
const refreshPrices = async ({ productIds } = {}) => {
    const offers = await Offer.find({ type: { $in: ["PRODUCT", "CATEGORY"] }, ...activeFilter() }).lean();

    const productBest = new Map();
    const categoryBest = new Map();
    for (const o of offers) {
        const map = o.type === "PRODUCT" ? productBest : categoryBest;
        const key = String(o.type === "PRODUCT" ? o.product : o.category);
        map.set(key, Math.max(map.get(key) || 0, o.discountPercent));
    }

    const filter = productIds ? { _id: { $in: productIds } } : {};
    const products = await Product.find(filter).select("price manualDiscountPercent discountPercent offerPercent offerSource salePrice category").lean();

    const ops = [];
    for (const p of products) {
        const manual = p.manualDiscountPercent === null || p.manualDiscountPercent === undefined ? p.discountPercent || 0 : p.manualDiscountPercent;
        const productOffer = productBest.get(String(p._id)) || 0;
        const categoryOffer = categoryBest.get(String(p.category)) || 0;

        const offerPercent = Math.max(productOffer, categoryOffer);
        const offerSource = offerPercent === 0 ? "" : productOffer >= categoryOffer ? "PRODUCT_OFFER" : "CATEGORY_OFFER";
        const discountPercent = Math.max(manual, offerPercent);
        const salePrice = round2(p.price * (1 - discountPercent / 100));

        if (
            p.manualDiscountPercent !== manual ||
            p.offerPercent !== offerPercent ||
            p.offerSource !== offerSource ||
            p.discountPercent !== discountPercent ||
            p.salePrice !== salePrice
        ) {
            ops.push({
                updateOne: {
                    filter: { _id: p._id },
                    update: { $set: { manualDiscountPercent: manual, offerPercent, offerSource, discountPercent, salePrice } },
                },
            });
        }
    }
    if (ops.length) await Product.bulkWrite(ops);
    return ops.length;
};

// ---------------------------------------------------------------------------
// Validation shared by product and category offers
// ---------------------------------------------------------------------------
// A plain date (from a date input) means the start of that day, or the END of it for an expiry / end date.
const parseDate = (v, endOfDay = false) => {
    if (blank(v)) return null;
    const text = String(v).trim();
    const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(text) ? `${text}T${endOfDay ? "23:59:59.999" : "00:00:00"}` : text);
    return Number.isNaN(d.getTime()) ? undefined : d;
};

const validateCommon = (body) => {
    const errors = {};

    const name = String(body.name || "").trim().replace(/\s+/g, " ");
    if (name.length < 3 || name.length > 60) errors.name = "Offer name must be 3-60 characters";

    const percent = Number(body.discountPercent);
    if (blank(body.discountPercent) || !Number.isInteger(percent) || percent < 1 || percent > 90) {
        errors.discountPercent = "Discount must be a whole number from 1 to 90";
    }

    const startsAt = parseDate(body.startsAt);
    const endsAt = parseDate(body.endsAt, true);
    if (startsAt === undefined) errors.startsAt = "Enter a valid start date";
    if (endsAt === undefined) errors.endsAt = "Enter a valid end date";
    if (endsAt && endsAt <= new Date()) errors.endsAt = "The end date must be in the future";
    else if (startsAt && endsAt && endsAt <= startsAt) errors.endsAt = "The end date must be after the start date";

    return { errors, data: { name, discountPercent: percent, startsAt: startsAt || null, endsAt: endsAt || null } };
};

const createOffer = async (type, body) => {
    const { errors, data } = validateCommon(body);

    let target = {};
    if (type === "PRODUCT") {
        const product = mongoose.isValidObjectId(body.product) ? await Product.findOne({ _id: body.product, isDeleted: false }).lean() : null;
        if (!product) errors.product = "Select a product";
        else target = { product: product._id };
    } else {
        const category = mongoose.isValidObjectId(body.category) ? await Category.findOne({ _id: body.category, isDeleted: false }).lean() : null;
        if (!category) errors.category = "Select a category";
        else target = { category: category._id };
    }
    if (Object.keys(errors).length) return { success: false, errors };

    await Offer.create({ type, ...target, ...data, isActive: true });
    await refreshPrices(type === "PRODUCT" ? { productIds: [target.product] } : {});
    return { success: true, message: `${type === "PRODUCT" ? "Product" : "Category"} offer created` };
};

const loadOffer = (id) => (mongoose.isValidObjectId(id) ? Offer.findById(id) : null);

const toggleOffer = async (id) => {
    const offer = await loadOffer(id);
    if (!offer) return { success: false, message: "Offer not found" };
    offer.isActive = !offer.isActive;
    await offer.save();
    await refreshPrices();
    return { success: true, message: offer.isActive ? "Offer activated" : "Offer paused", isActive: offer.isActive };
};

const deleteOffer = async (id) => {
    const offer = await loadOffer(id);
    if (!offer) return { success: false, message: "Offer not found" };
    await Offer.deleteOne({ _id: offer._id });
    if (offer.type !== "REFERRAL") await refreshPrices();
    return { success: true, message: "Offer deleted" };
};

const getOffers = async (type, { page = 1, limit = PAGE_SIZE } = {}) => {
    const query = { type };
    const total = await Offer.countDocuments(query);
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const currentPage = Math.min(Math.max(1, parseInt(page, 10) || 1), totalPages);

    const offers = await Offer.find(query)
        .populate("product", "name images price")
        .populate("category", "name")
        .sort({ createdAt: -1, _id: -1 })
        .skip((currentPage - 1) * limit)
        .limit(limit)
        .lean();

    const now = new Date();
    return {
        offers: offers.map((o) => ({
            ...o,
            state: !o.isActive ? "PAUSED" : o.startsAt && o.startsAt > now ? "SCHEDULED" : o.endsAt && o.endsAt <= now ? "EXPIRED" : "LIVE",
        })),
        total,
        totalPages,
        currentPage,
    };
};

/** Products and categories the offer form can pick from. */
const getOfferTargets = async () => {
    const [products, categories] = await Promise.all([
        Product.find({ isDeleted: false }).select("name price").sort({ name: 1 }).lean(),
        Category.find({ isDeleted: false }).select("name").sort({ name: 1 }).lean(),
    ]);
    return { products, categories };
};

// ---------------------------------------------------------------------------
// Referral offer: one setting - the wallet reward for the sharer and for the new customer
// ---------------------------------------------------------------------------
const getReferralOffer = async () => Offer.findOne({ type: "REFERRAL" }).lean();

const saveReferralOffer = async (body) => {
    const errors = {};
    const referrerReward = Number(body.referrerReward);
    const refereeReward = Number(body.refereeReward);
    if (blank(body.referrerReward) || Number.isNaN(referrerReward) || referrerReward < 0 || referrerReward > 100000) errors.referrerReward = "Enter an amount from 0 to 100000";
    if (blank(body.refereeReward) || Number.isNaN(refereeReward) || refereeReward < 0 || refereeReward > 100000) errors.refereeReward = "Enter an amount from 0 to 100000";
    if (!errors.referrerReward && !errors.refereeReward && referrerReward === 0 && refereeReward === 0) errors.referrerReward = "At least one reward must be more than 0";

    const startsAt = parseDate(body.startsAt);
    const endsAt = parseDate(body.endsAt, true);
    if (startsAt === undefined) errors.startsAt = "Enter a valid start date";
    if (endsAt === undefined) errors.endsAt = "Enter a valid end date";
    if (endsAt && endsAt <= new Date()) errors.endsAt = "The end date must be in the future";
    else if (startsAt && endsAt && endsAt <= startsAt) errors.endsAt = "The end date must be after the start date";

    if (Object.keys(errors).length) return { success: false, errors };

    await Offer.findOneAndUpdate(
        { type: "REFERRAL" },
        {
            type: "REFERRAL",
            name: "Referral reward",
            referrerReward: round2(referrerReward),
            refereeReward: round2(refereeReward),
            startsAt: startsAt || null,
            endsAt: endsAt || null,
            isActive: body.isActive === "true" || body.isActive === "on" || body.isActive === true,
        },
        { upsert: true, new: true, setDefaultsOnInsert: true }
    );
    return { success: true, message: "Referral offer saved" };
};

/** The referral offer if it is switched on and inside its dates, else null. */
const getActiveReferralOffer = async () => Offer.findOne({ type: "REFERRAL", ...activeFilter() }).lean();

module.exports = {
    refreshPrices,
    createOffer,
    toggleOffer,
    deleteOffer,
    getOffers,
    getOfferTargets,
    getReferralOffer,
    saveReferralOffer,
    getActiveReferralOffer,
};
