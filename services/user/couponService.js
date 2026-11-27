const Coupon = require("../../models/user/couponModel");
const Order = require("../../models/user/orderModel");
const escapeRegex = require("../../utils/escapeRegex");
const { COUPON_PAGE_SIZE } = require("../../config/constants");

const round2 = (n) => Math.round(n * 100) / 100;
const CODE_PATTERN = /^[A-Z0-9]{3,20}$/;

const activeNow = () => {
    const now = new Date();
    return {
        isActive: true,
        $and: [
            { $or: [{ startsAt: null }, { startsAt: { $lte: now } }] },
            { $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }] },
        ],
    };
};

const couponSaving = (coupon, price) => {
    let saving = coupon.discountType === "PERCENT" ? (price * coupon.discountValue) / 100 : coupon.discountValue;
    if (coupon.discountType === "PERCENT" && coupon.maxDiscount) saving = Math.min(saving, coupon.maxDiscount);
    return round2(Math.min(saving, price));
};

const couponLabel = (c) => (c.discountType === "PERCENT" ? `${c.discountValue}% off` : `$${c.discountValue} off`);

/** Orders that really used a coupon: not cancelled, and not an online payment that failed. */
const usageQuery = (code, userId) => {
    const q = { couponCode: code, status: { $ne: "CANCELLED" }, paymentStatus: { $ne: "FAILED" } };
    if (userId) q.user = userId;
    return q;
};

/** Active, non-expired coupons shown as "Available offers" on a product. */
const getAvailableCoupons = async (price) => {
    const coupons = await Coupon.find(activeNow()).sort({ discountValue: -1 }).lean();

    return coupons.map((c) => ({
        code: c.code,
        description: c.description,
        label: couponLabel(c),
        minPurchase: c.minPurchase || 0,
        eligible: price >= (c.minPurchase || 0),
        saving: couponSaving(c, price),
    }));
};

/**
 * Checks a coupon against a cart subtotal for one customer.
 * Returns { ok: true, coupon, discount } or { ok: false, message }.
 */
const evaluateCoupon = async (rawCode, userId, subtotal) => {
    const code = String(rawCode || "").trim().toUpperCase();
    if (!code) return { ok: false, message: "Enter a coupon code" };
    if (!CODE_PATTERN.test(code)) return { ok: false, message: "That coupon code is not valid" };

    const coupon = await Coupon.findOne({ code }).lean();
    if (!coupon || !coupon.isActive) return { ok: false, message: "That coupon code is not valid" };

    const now = new Date();
    if (coupon.startsAt && coupon.startsAt > now) return { ok: false, message: "This coupon is not active yet" };
    if (coupon.expiresAt && coupon.expiresAt <= now) return { ok: false, message: "This coupon has expired" };

    if (subtotal < (coupon.minPurchase || 0)) {
        return { ok: false, message: `Add items worth $${round2((coupon.minPurchase || 0) - subtotal)} more to use this coupon (minimum purchase $${coupon.minPurchase})` };
    }

    if (coupon.usageLimit) {
        const used = await Order.countDocuments(usageQuery(code));
        if (used >= coupon.usageLimit) return { ok: false, message: "This coupon has reached its usage limit" };
    }
    const perUser = coupon.perUserLimit || 1;
    const usedByUser = await Order.countDocuments(usageQuery(code, userId));
    if (usedByUser >= perUser) {
        return { ok: false, message: perUser === 1 ? "You have already used this coupon" : `You can use this coupon only ${perUser} times` };
    }

    const discount = couponSaving(coupon, subtotal);
    if (discount <= 0) return { ok: false, message: "This coupon gives no discount on your bag" };

    return { ok: true, coupon, discount };
};

// ---------------------------------------------------------------------------
// Admin: create / list / delete
// ---------------------------------------------------------------------------
const blank = (v) => v === undefined || v === null || String(v).trim() === "";

// A plain date (from a date input) means the start of that day, or the END of it for an expiry / end date.
const parseDate = (v, endOfDay = false) => {
    if (blank(v)) return null;
    const text = String(v).trim();
    const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(text) ? `${text}T${endOfDay ? "23:59:59.999" : "00:00:00"}` : text);
    return Number.isNaN(d.getTime()) ? undefined : d;
};

const validateCouponInput = async (body) => {
    const errors = {};

    const code = String(body.code || "").trim().toUpperCase();
    if (!CODE_PATTERN.test(code)) errors.code = "Code must be 3-20 letters or numbers, no spaces";
    else if (await Coupon.exists({ code })) errors.code = "A coupon with this code already exists";

    const description = String(body.description || "").trim().replace(/\s+/g, " ");
    if (description.length > 120) errors.description = "Description can be at most 120 characters";

    const discountType = String(body.discountType || "").toUpperCase();
    if (!["PERCENT", "FLAT"].includes(discountType)) errors.discountType = "Choose percentage or flat";

    const discountValue = Number(body.discountValue);
    if (blank(body.discountValue) || Number.isNaN(discountValue) || discountValue <= 0) {
        errors.discountValue = "Enter a discount greater than 0";
    } else if (discountType === "PERCENT" && (discountValue > 90 || !/^\d+(\.\d{1,2})?$/.test(String(body.discountValue).trim()))) {
        errors.discountValue = "Percentage must be between 1 and 90";
    } else if (discountType === "FLAT" && discountValue > 1000000) {
        errors.discountValue = "That amount is too large";
    }

    const minPurchase = blank(body.minPurchase) ? 0 : Number(body.minPurchase);
    if (Number.isNaN(minPurchase) || minPurchase < 0) errors.minPurchase = "Minimum purchase cannot be negative";
    else if (discountType === "FLAT" && !errors.discountValue && minPurchase > 0 && discountValue >= minPurchase) {
        errors.discountValue = "A flat discount must be smaller than the minimum purchase";
    }

    let maxDiscount = null;
    if (!blank(body.maxDiscount)) {
        maxDiscount = Number(body.maxDiscount);
        if (discountType !== "PERCENT") errors.maxDiscount = "Maximum discount applies to percentage coupons only";
        else if (Number.isNaN(maxDiscount) || maxDiscount <= 0) errors.maxDiscount = "Enter a maximum discount greater than 0";
    }

    const startsAt = parseDate(body.startsAt);
    const expiresAt = parseDate(body.expiresAt, true);
    if (startsAt === undefined) errors.startsAt = "Enter a valid start date";
    if (expiresAt === undefined) errors.expiresAt = "Enter a valid expiry date";
    if (expiresAt && expiresAt <= new Date()) errors.expiresAt = "Expiry must be in the future";
    else if (startsAt && expiresAt && expiresAt <= startsAt) errors.expiresAt = "Expiry must be after the start date";

    let usageLimit = null;
    if (!blank(body.usageLimit)) {
        usageLimit = Number(body.usageLimit);
        if (!Number.isInteger(usageLimit) || usageLimit < 1 || usageLimit > 1000000) errors.usageLimit = "Usage limit must be a whole number of 1 or more";
    }

    const perUserLimit = blank(body.perUserLimit) ? 1 : Number(body.perUserLimit);
    if (!Number.isInteger(perUserLimit) || perUserLimit < 1 || perUserLimit > 100) errors.perUserLimit = "Per-customer limit must be a whole number from 1 to 100";

    return {
        errors,
        data: {
            code,
            description,
            discountType,
            discountValue,
            maxDiscount,
            minPurchase,
            startsAt: startsAt || null,
            expiresAt: expiresAt || null,
            usageLimit,
            perUserLimit,
        },
    };
};

const createCoupon = async (body) => {
    const { errors, data } = await validateCouponInput(body);
    if (Object.keys(errors).length) return { success: false, errors };

    try {
        const coupon = await Coupon.create({ ...data, isActive: true });
        return { success: true, message: `Coupon ${coupon.code} created`, coupon };
    } catch (error) {
        if (error && error.code === 11000) return { success: false, errors: { code: "A coupon with this code already exists" } };
        throw error;
    }
};

const getCoupons = async ({ search = "", page = 1, limit = COUPON_PAGE_SIZE }) => {
    const query = {};
    const term = String(search || "").trim().slice(0, 40);
    if (term) query.$or = [{ code: new RegExp(escapeRegex(term), "i") }, { description: new RegExp(escapeRegex(term), "i") }];

    const total = await Coupon.countDocuments(query);
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const currentPage = Math.min(Math.max(1, parseInt(page, 10) || 1), totalPages);

    const coupons = await Coupon.find(query).sort({ createdAt: -1, _id: -1 }).skip((currentPage - 1) * limit).limit(limit).lean();

    // How many times each coupon has really been used.
    const used = await Order.aggregate([
        { $match: { couponCode: { $in: coupons.map((c) => c.code) }, status: { $ne: "CANCELLED" }, paymentStatus: { $ne: "FAILED" } } },
        { $group: { _id: "$couponCode", count: { $sum: 1 } } },
    ]);
    const usedMap = new Map(used.map((u) => [u._id, u.count]));

    return { coupons: coupons.map((c) => ({ ...c, used: usedMap.get(c.code) || 0 })), total, totalPages, currentPage, search: term };
};

const deleteCoupon = async (id) => {
    if (!/^[0-9a-fA-F]{24}$/.test(String(id))) return { success: false, message: "Coupon not found" };
    const coupon = await Coupon.findByIdAndDelete(id);
    if (!coupon) return { success: false, message: "Coupon not found" };
    // Past orders keep the code and amount they were charged (they store their own snapshot).
    return { success: true, message: `Coupon ${coupon.code} deleted` };
};

module.exports = { getAvailableCoupons, evaluateCoupon, couponSaving, couponLabel, createCoupon, getCoupons, deleteCoupon, CODE_PATTERN };
