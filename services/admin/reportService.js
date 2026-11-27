const Order = require("../../models/user/orderModel");
const Category = require("../../models/admin/categoryModel");
const { REPORT_PAGE_SIZE } = require("../../config/constants");

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

/**
 * An order counts as a sale when it was not cancelled and the money is real:
 * Cash on Delivery orders, or online / wallet orders that were actually paid.
 */
const VALID_SALE = {
    status: { $ne: "CANCELLED" },
    $or: [{ paymentMethod: "COD" }, { paymentStatus: "PAID" }],
};

const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0);
const endOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999);
const parseDay = (v) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(v || ""))) return null;
    const [y, m, d] = v.split("-").map(Number);
    const date = new Date(y, m - 1, d);
    return date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d ? date : null;
};
const fmtDay = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

const PERIODS = ["daily", "weekly", "monthly", "yearly", "custom"];

/**
 * Turns the report filter into a date range.
 *   daily   today          weekly  last 7 days (today included)
 *   monthly this month     yearly  this year          custom  from .. to
 */
const resolveRange = ({ period, from, to }) => {
    const now = new Date();
    const chosen = PERIODS.includes(period) ? period : "daily";
    let start;
    let end = endOfDay(now);

    if (chosen === "daily") start = startOfDay(now);
    else if (chosen === "weekly") start = startOfDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6));
    else if (chosen === "monthly") start = new Date(now.getFullYear(), now.getMonth(), 1);
    else if (chosen === "yearly") start = new Date(now.getFullYear(), 0, 1);
    else {
        const f = parseDay(from);
        const t = parseDay(to);
        if (!f || !t) return { error: "Choose both a start date and an end date", period: chosen };
        if (f > t) return { error: "The start date cannot be after the end date", period: chosen };
        if (startOfDay(f) > endOfDay(now)) return { error: "The start date cannot be in the future", period: chosen };
        start = startOfDay(f);
        end = endOfDay(t);
    }
    return { period: chosen, start, end, from: fmtDay(start), to: fmtDay(end) };
};

const rangeMatch = (range) => ({ ...VALID_SALE, createdAt: { $gte: range.start, $lte: range.end } });

const getSalesReport = async ({ period, from, to, page = 1, all = false }) => {
    const range = resolveRange({ period, from, to });
    if (range.error) return { error: range.error, period: range.period, from: from || "", to: to || "" };

    const match = rangeMatch(range);

    const [sum] = await Order.aggregate([
        { $match: match },
        {
            $group: {
                _id: null,
                orderCount: { $sum: 1 },
                grossAmount: { $sum: "$mrpTotal" },
                offerDiscount: { $sum: "$discount" },
                couponDiscount: { $sum: { $ifNull: ["$couponDiscount", 0] } },
                orderAmount: { $sum: "$total" },
                refunded: { $sum: { $ifNull: ["$refundTotal", 0] } },
                couponOrders: { $sum: { $cond: [{ $gt: [{ $ifNull: ["$couponDiscount", 0] }, 0] }, 1, 0] } },
            },
        },
    ]);

    const s = sum || { orderCount: 0, grossAmount: 0, offerDiscount: 0, couponDiscount: 0, orderAmount: 0, refunded: 0, couponOrders: 0 };
    const summary = {
        orderCount: s.orderCount,
        couponOrders: s.couponOrders,
        grossAmount: round2(s.grossAmount),
        offerDiscount: round2(s.offerDiscount),
        couponDiscount: round2(s.couponDiscount),
        totalDiscount: round2(s.offerDiscount + s.couponDiscount),
        orderAmount: round2(s.orderAmount),
        refunded: round2(s.refunded),
        netRevenue: round2(s.orderAmount - s.refunded),
    };

    const total = s.orderCount;
    const totalPages = Math.max(1, Math.ceil(total / REPORT_PAGE_SIZE));
    const currentPage = all ? 1 : Math.min(Math.max(1, parseInt(page, 10) || 1), totalPages);

    let query = Order.find(match)
        .select("orderId createdAt customerName items mrpTotal discount couponCode couponDiscount total refundTotal status paymentMethod")
        .sort({ createdAt: -1, _id: -1 });
    if (!all) query = query.skip((currentPage - 1) * REPORT_PAGE_SIZE).limit(REPORT_PAGE_SIZE);
    const orders = await query.lean();

    const rows = orders.map((o) => ({
        orderId: o.orderId,
        date: o.createdAt,
        customer: o.customerName,
        items: o.items.reduce((n, i) => n + (i.quantity - (i.cancelledQty || 0)), 0),
        gross: round2(o.mrpTotal),
        offerDiscount: round2(o.discount),
        couponCode: o.couponCode || "",
        couponDiscount: round2(o.couponDiscount || 0),
        total: round2(o.total),
        refunded: round2(o.refundTotal || 0),
        payment: o.paymentMethod,
        status: o.status,
    }));

    return { period: range.period, from: range.from, to: range.to, range, summary, rows, total, totalPages, currentPage };
};

// ---------------------------------------------------------------------------
// Dashboard
// ---------------------------------------------------------------------------

/** Units still sold on an order line = ordered - cancelled - returned (approved). */
const NET_QTY = {
    $subtract: [
        "$items.quantity",
        {
            $add: [
                { $ifNull: ["$items.cancelledQty", 0] },
                {
                    $sum: {
                        $map: {
                            input: { $filter: { input: { $ifNull: ["$items.returns", []] }, cond: { $eq: ["$$this.status", "APPROVED"] } } },
                            in: "$$this.quantity",
                        },
                    },
                },
            ],
        },
    ],
};

const PER_UNIT_PAID = {
    $subtract: ["$items.price", { $cond: [{ $gt: ["$items.quantity", 0] }, { $divide: [{ $ifNull: ["$items.couponDiscount", 0] }, "$items.quantity"] }, 0] }],
};

const rankedLines = (groupId, extra = {}) => [
    { $match: VALID_SALE },
    { $unwind: "$items" },
    { $addFields: { netQty: NET_QTY } },
    { $match: { netQty: { $gt: 0 } } },
    {
        $group: {
            _id: groupId,
            units: { $sum: "$netQty" },
            revenue: { $sum: { $multiply: ["$netQty", PER_UNIT_PAID] } },
            ...extra,
        },
    },
    { $sort: { units: -1, revenue: -1, _id: 1 } },
    { $limit: 10 },
];

const topProducts = async () => {
    const rows = await Order.aggregate(rankedLines("$items.product", { name: { $first: "$items.name" }, image: { $first: "$items.image" }, brand: { $first: "$items.brand" } }));
    return rows.map((r) => ({ name: r.name, image: r.image, brand: r.brand, units: r.units, revenue: round2(r.revenue) }));
};

const topBrands = async () => {
    const rows = await Order.aggregate(rankedLines({ $cond: [{ $in: [{ $ifNull: ["$items.brand", ""] }, ["", null]] }, "Unbranded", "$items.brand"] }));
    return rows.map((r) => ({ name: r._id, units: r.units, revenue: round2(r.revenue) }));
};

const topCategories = async () => {
    // Older orders have no category snapshot on the line: fall back to the product's current category.
    const rows = await Order.aggregate([
        { $match: VALID_SALE },
        { $unwind: "$items" },
        { $lookup: { from: "products", localField: "items.product", foreignField: "_id", as: "prod" } },
        { $addFields: { catId: { $ifNull: ["$items.category", { $arrayElemAt: ["$prod.category", 0] }] }, netQty: NET_QTY } },
        { $match: { netQty: { $gt: 0 }, catId: { $ne: null } } },
        { $group: { _id: "$catId", units: { $sum: "$netQty" }, revenue: { $sum: { $multiply: ["$netQty", PER_UNIT_PAID] } } } },
        { $sort: { units: -1, revenue: -1, _id: 1 } },
        { $limit: 10 },
    ]);
    const cats = await Category.find({ _id: { $in: rows.map((r) => r._id) } }).select("name").lean();
    const names = new Map(cats.map((c) => [String(c._id), c.name]));
    return rows.map((r) => ({ name: names.get(String(r._id)) || "Unknown", units: r.units, revenue: round2(r.revenue) }));
};

const CHART_FILTERS = ["daily", "weekly", "monthly", "yearly"];

/** Sales per bucket for the dashboard chart: last 30 days / 12 weeks / 12 months / 5 years. */
const getSalesChart = async (filter) => {
    const mode = CHART_FILTERS.includes(filter) ? filter : "monthly";
    const now = new Date();
    const buckets = []; // { key, label, start }

    if (mode === "daily") {
        for (let i = 29; i >= 0; i--) {
            const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
            buckets.push({ key: fmtDay(d), label: d.toLocaleDateString("en-GB", { day: "2-digit", month: "short" }), start: d });
        }
    } else if (mode === "weekly") {
        const dow = (now.getDay() + 6) % 7; // Monday = 0
        for (let i = 11; i >= 0; i--) {
            const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - dow - i * 7);
            buckets.push({ key: fmtDay(d), label: "Wk " + d.toLocaleDateString("en-GB", { day: "2-digit", month: "short" }), start: d });
        }
    } else if (mode === "monthly") {
        for (let i = 11; i >= 0; i--) {
            const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
            buckets.push({ key: `${d.getFullYear()}-${d.getMonth()}`, label: d.toLocaleDateString("en-GB", { month: "short", year: "2-digit" }), start: d });
        }
    } else {
        for (let i = 4; i >= 0; i--) {
            const d = new Date(now.getFullYear() - i, 0, 1);
            buckets.push({ key: String(d.getFullYear()), label: String(d.getFullYear()), start: d });
        }
    }

    const orders = await Order.find({ ...VALID_SALE, createdAt: { $gte: buckets[0].start } }).select("createdAt total refundTotal").lean();

    const keyOf = (date) => {
        if (mode === "daily") return fmtDay(date);
        if (mode === "monthly") return `${date.getFullYear()}-${date.getMonth()}`;
        if (mode === "yearly") return String(date.getFullYear());
        const dow = (date.getDay() + 6) % 7;
        return fmtDay(new Date(date.getFullYear(), date.getMonth(), date.getDate() - dow));
    };

    const data = new Map(buckets.map((b) => [b.key, { amount: 0, orders: 0 }]));
    for (const o of orders) {
        const slot = data.get(keyOf(new Date(o.createdAt)));
        if (slot) {
            slot.amount += o.total - (o.refundTotal || 0);
            slot.orders += 1;
        }
    }

    return {
        filter: mode,
        labels: buckets.map((b) => b.label),
        amounts: buckets.map((b) => round2(data.get(b.key).amount)),
        orders: buckets.map((b) => data.get(b.key).orders),
    };
};

const getDashboard = async (chartFilter) => {
    const [chart, products, categories, brands, [totals]] = await Promise.all([
        getSalesChart(chartFilter),
        topProducts(),
        topCategories(),
        topBrands(),
        Order.aggregate([
            { $match: VALID_SALE },
            { $group: { _id: null, orders: { $sum: 1 }, revenue: { $sum: { $subtract: ["$total", { $ifNull: ["$refundTotal", 0] }] } }, discounts: { $sum: { $add: ["$discount", { $ifNull: ["$couponDiscount", 0] }] } } } },
        ]),
    ]);

    return {
        chart,
        topProducts: products,
        topCategories: categories,
        topBrands: brands,
        totals: { orders: totals ? totals.orders : 0, revenue: round2(totals ? totals.revenue : 0), discounts: round2(totals ? totals.discounts : 0) },
    };
};

module.exports = { getSalesReport, getDashboard, getSalesChart, PERIODS, CHART_FILTERS, resolveRange };
