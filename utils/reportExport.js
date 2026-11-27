const { PdfDoc, PAGE_W, PAGE_H } = require("./pdfInvoice");
const { buildXlsx } = require("./xlsx");

const money = (n) => "$" + (Number(n) || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtDate = (d) => new Date(d).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
const PAY = { COD: "COD", RAZORPAY: "Razorpay", PAYPAL: "PayPal", WALLET: "Wallet" };

const periodTitle = (report) => {
    const names = { daily: "Daily report (today)", weekly: "Weekly report (last 7 days)", monthly: "Monthly report (this month)", yearly: "Yearly report (this year)", custom: "Custom report" };
    return `${names[report.period] || "Sales report"}: ${fmtDate(report.range.start)} to ${fmtDate(report.range.end)}`;
};

const summaryLines = (s) => [
    ["Total orders", String(s.orderCount)],
    ["Orders that used a coupon", String(s.couponOrders)],
    ["Gross amount (regular price)", money(s.grossAmount)],
    ["Offer discounts (product / category)", money(s.offerDiscount)],
    ["Coupon deductions", money(s.couponDiscount)],
    ["Total discount", money(s.totalDiscount)],
    ["Order amount", money(s.orderAmount)],
    ["Refunded to wallets (returns)", money(s.refunded)],
    ["Net revenue", money(s.netRevenue)],
];

// ---------------------------------------------------------------------------
// PDF
// ---------------------------------------------------------------------------
const buildSalesReportPdf = (report) => {
    const doc = new PdfDoc();
    const M = 40;
    const CW = PAGE_W - M * 2;
    const BOTTOM = PAGE_H - 50;
    const olive = [0.42, 0.42, 0.24];

    doc.color(...olive);
    doc.text("KIYARA JEWELS", M, 36, { size: 20, bold: true });
    doc.color(0, 0, 0);
    doc.text("SALES REPORT", M, 40, { size: 14, bold: true, align: "right", width: CW });
    doc.line(M, 66, PAGE_W - M, 66, 1);
    doc.text(periodTitle(report), M, 74, { size: 10 });
    doc.color(0.4, 0.4, 0.4);
    doc.text(`Generated on ${fmtDate(new Date())}`, M, 88, { size: 8 });
    doc.color(0, 0, 0);

    let y = 110;
    summaryLines(report.summary).forEach(([k, v], i) => {
        const bold = k === "Net revenue" || k === "Total orders";
        doc.text(k, M, y, { size: 10, bold });
        doc.text(v, M + 230, y, { size: 10, bold, align: "right", width: 120 });
        y += 16;
        if (i === 8) y += 4;
    });
    y += 10;

    // order table
    const cols = [
        { h: "Date", w: 58, k: (r) => fmtDate(r.date) },
        { h: "Order ID", w: 62, k: (r) => r.orderId },
        { h: "Customer", w: 100, k: (r) => String(r.customer || "").slice(0, 20) },
        { h: "Items", w: 30, k: (r) => String(r.items), right: true },
        { h: "Gross", w: 56, k: (r) => money(r.gross), right: true },
        { h: "Offer disc.", w: 52, k: (r) => money(r.offerDiscount), right: true },
        { h: "Coupon", w: 56, k: (r) => (r.couponDiscount ? money(r.couponDiscount) : "-"), right: true },
        { h: "Total", w: 56, k: (r) => money(r.total), right: true },
    ];
    const tableW = cols.reduce((a, c) => a + c.w, 0);
    const scale = CW / tableW;

    const head = () => {
        doc.color(0.42, 0.42, 0.24);
        doc.rect(M, y - 3, CW, 16);
        doc.color(1, 1, 1);
        let x = M;
        cols.forEach((c) => {
            doc.text(c.h, x + 3, y, { size: 8, bold: true, align: c.right ? "right" : "left", width: c.w * scale - 6 });
            x += c.w * scale;
        });
        doc.color(0, 0, 0);
        y += 18;
    };
    head();

    if (!report.rows.length) {
        doc.text("No sales in this period.", M, y + 6, { size: 10 });
    }
    report.rows.forEach((r) => {
        if (y > BOTTOM) {
            doc.addPage();
            y = 50;
            head();
        }
        let x = M;
        cols.forEach((c) => {
            doc.text(c.k(r), x + 3, y, { size: 8, align: c.right ? "right" : "left", width: c.w * scale - 6 });
            x += c.w * scale;
        });
        doc.line(M, y + 11, PAGE_W - M, y + 11, 0.3);
        y += 15;
    });

    return doc.toBuffer();
};

// ---------------------------------------------------------------------------
// Excel
// ---------------------------------------------------------------------------
const buildSalesReportXlsx = (report) => {
    const s = report.summary;
    const h = (v) => ({ v, header: true });
    const m = (v, bold) => ({ v: Number(v) || 0, money: true, bold: Boolean(bold) });
    const b = (v) => ({ v, bold: true });

    const summary = {
        name: "Summary",
        widths: [38, 20],
        rows: [
            [b("KIYARA JEWELS - Sales report")],
            [periodTitle(report)],
            [`Generated on ${fmtDate(new Date())}`],
            [],
            [h("Measure"), h("Value")],
            ["Total orders", s.orderCount],
            ["Orders that used a coupon", s.couponOrders],
            ["Gross amount (regular price)", m(s.grossAmount)],
            ["Offer discounts (product / category)", m(s.offerDiscount)],
            ["Coupon deductions", m(s.couponDiscount)],
            ["Total discount", m(s.totalDiscount)],
            ["Order amount", m(s.orderAmount)],
            ["Refunded to wallets (returns)", m(s.refunded)],
            [b("Net revenue"), m(s.netRevenue, true)],
        ],
    };

    const orders = {
        name: "Orders",
        widths: [14, 14, 24, 8, 14, 14, 14, 14, 14, 14, 12, 14],
        rows: [
            ["Date", "Order ID", "Customer", "Items", "Gross", "Offer discount", "Coupon", "Coupon amount", "Order amount", "Refunded", "Payment", "Status"].map(h),
            ...report.rows.map((r) => [
                fmtDate(r.date),
                r.orderId,
                r.customer,
                r.items,
                m(r.gross),
                m(r.offerDiscount),
                r.couponCode || "",
                m(r.couponDiscount),
                m(r.total),
                m(r.refunded),
                PAY[r.payment] || r.payment,
                r.status,
            ]),
            [],
            [b("Totals"), "", "", "", m(s.grossAmount, true), m(s.offerDiscount, true), "", m(s.couponDiscount, true), m(s.orderAmount, true), m(s.refunded, true)],
        ],
    };

    return buildXlsx([summary, orders]);
};

module.exports = { buildSalesReportPdf, buildSalesReportXlsx };
