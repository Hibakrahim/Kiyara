/**
 * Minimal, dependency-free PDF writer used for order invoices.
 * Uses the built-in Helvetica fonts (no font files, no npm package), supports
 * multiple pages, text, lines and filled rectangles - everything an invoice needs.
 */

// Helvetica glyph widths for ASCII 32..126 (1/1000 em), regular and bold.
const W_REG = [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584];
const W_BOLD = [278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584];

const PAGE_W = 595.28;
const PAGE_H = 841.89;

// Everything that is written into the PDF must fit WinAnsi (latin1); anything else becomes "?".
const clean = (value) =>
    String(value === undefined || value === null ? "" : value)
        .replace(/[\r\n\t]+/g, " ")
        .replace(/[^\x20-\x7e\xa0-\xff]/g, "?");

const escapePdf = (s) => s.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");

const textWidth = (str, size, bold) => {
    const table = bold ? W_BOLD : W_REG;
    let w = 0;
    for (const ch of str) {
        const code = ch.charCodeAt(0);
        w += code >= 32 && code <= 126 ? table[code - 32] : 556;
    }
    return (w * size) / 1000;
};

/** Splits text into lines that fit maxWidth. */
const wrapText = (str, size, bold, maxWidth) => {
    const words = clean(str).split(" ").filter(Boolean);
    const lines = [];
    let current = "";
    for (const word of words) {
        const candidate = current ? current + " " + word : word;
        if (textWidth(candidate, size, bold) <= maxWidth) {
            current = candidate;
        } else {
            if (current) lines.push(current);
            // a single very long word: hard-cut it
            let rest = word;
            while (textWidth(rest, size, bold) > maxWidth && rest.length > 1) {
                let cut = rest.length - 1;
                while (cut > 1 && textWidth(rest.slice(0, cut), size, bold) > maxWidth) cut--;
                lines.push(rest.slice(0, cut));
                rest = rest.slice(cut);
            }
            current = rest;
        }
    }
    if (current) lines.push(current);
    return lines.length ? lines : [""];
};

class PdfDoc {
    constructor() {
        this.pages = [];
        this.addPage();
    }

    addPage() {
        this.ops = [];
        this.pages.push(this.ops);
    }

    color(r, g, b) { this.ops.push(`${r} ${g} ${b} rg ${r} ${g} ${b} RG`); }

    // y is measured from the TOP of the page (more natural for layout)
    text(str, x, y, { size = 10, bold = false, align = "left", width = 0 } = {}) {
        str = clean(str);
        let px = x;
        if (align === "right") px = x + width - textWidth(str, size, bold);
        else if (align === "center") px = x + (width - textWidth(str, size, bold)) / 2;
        const py = PAGE_H - y - size * 0.8;
        this.ops.push(`BT /${bold ? "F2" : "F1"} ${size} Tf ${px.toFixed(2)} ${py.toFixed(2)} Td (${escapePdf(str)}) Tj ET`);
    }

    line(x1, y1, x2, y2, width = 0.6) {
        this.ops.push(`${width} w ${x1.toFixed(2)} ${(PAGE_H - y1).toFixed(2)} m ${x2.toFixed(2)} ${(PAGE_H - y2).toFixed(2)} l S`);
    }

    rect(x, y, w, h) {
        this.ops.push(`${x.toFixed(2)} ${(PAGE_H - y - h).toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re f`);
    }

    toBuffer() {
        const objects = [];
        const add = (body) => { objects.push(body); return objects.length; }; // returns object number

        const catalog = add(null);   // 1
        const pagesObj = add(null);  // 2
        const f1 = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
        const f2 = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");

        const pageNums = [];
        for (const ops of this.pages) {
            const content = ops.join("\n");
            const contentNum = add(`<< /Length ${Buffer.byteLength(content, "latin1")} >>\nstream\n${content}\nendstream`);
            const pageNum = add(
                `<< /Type /Page /Parent ${pagesObj} 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] ` +
                `/Resources << /Font << /F1 ${f1} 0 R /F2 ${f2} 0 R >> >> /Contents ${contentNum} 0 R >>`
            );
            pageNums.push(pageNum);
        }
        objects[catalog - 1] = `<< /Type /Catalog /Pages ${pagesObj} 0 R >>`;
        objects[pagesObj - 1] = `<< /Type /Pages /Kids [${pageNums.map((n) => `${n} 0 R`).join(" ")}] /Count ${pageNums.length} >>`;

        let out = "%PDF-1.4\n";
        const offsets = [];
        objects.forEach((body, i) => {
            offsets.push(Buffer.byteLength(out, "latin1"));
            out += `${i + 1} 0 obj\n${body}\nendobj\n`;
        });
        const xref = Buffer.byteLength(out, "latin1");
        out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
        offsets.forEach((o) => { out += String(o).padStart(10, "0") + " 00000 n \n"; });
        out += `trailer\n<< /Size ${objects.length + 1} /Root ${catalog} 0 R >>\nstartxref\n${xref}\n%%EOF`;
        return Buffer.from(out, "latin1");
    }
}

const { qtyState } = require("../helpers/orderItems");

const money = (n) => "$" + (Number(n) || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const formatDate = (d) => new Date(d).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });

/** Builds the invoice PDF (Buffer) for an order document. */
const buildInvoicePdf = (order) => {
    const doc = new PdfDoc();
    const M = 45;                  // page margin
    const CW = PAGE_W - M * 2;     // content width
    const olive = [0.42, 0.42, 0.24];
    const BOTTOM = PAGE_H - 60;

    const header = () => {
        doc.color(...olive);
        doc.text("KIYARA JEWELS", M, 40, { size: 22, bold: true });
        doc.color(0.3, 0.3, 0.3);
        doc.text("Timeless fine jewellery", M, 68, { size: 9 });
        doc.color(0, 0, 0);
        doc.text("TAX INVOICE", M, 42, { size: 16, bold: true, align: "right", width: CW });
        doc.line(M, 88, PAGE_W - M, 88, 1);
    };
    header();

    // ----- invoice meta (left) and delivery address (right)
    const invoiceNo = "INV-" + order.orderId.replace(/^[A-Z]+-/, "");
    let y = 104;
    doc.color(0.4, 0.4, 0.4);
    doc.text("INVOICE DETAILS", M, y, { size: 8, bold: true });
    doc.text("DELIVERY ADDRESS", M + CW / 2 + 10, y, { size: 8, bold: true });
    doc.color(0, 0, 0);

    const meta = [
        ["Invoice no:", invoiceNo],
        ["Order ID:", order.orderId],
        ["Order date:", formatDate(order.createdAt)],
        ["Payment:", { COD: "Cash on Delivery", RAZORPAY: "Razorpay", PAYPAL: "PayPal", WALLET: "KIYARA Wallet" }[order.paymentMethod] || order.paymentMethod],
        ["Payment status:", order.paymentStatus === "PAID" ? "Paid" : order.paymentStatus === "FAILED" ? "Failed" : "Pending"],
    ];
    meta.forEach(([k, v], i) => {
        doc.text(k, M, y + 16 + i * 15, { size: 9.5, bold: true });
        doc.text(v, M + 90, y + 16 + i * 15, { size: 9.5 });
    });

    const a = order.address || {};
    const addrLines = [
        a.name,
        ...wrapText([a.addressLine1, a.addressLine2].filter(Boolean).join(", "), 9.5, false, CW / 2 - 10),
        [a.city, a.state].filter(Boolean).join(", ") + (a.pinCode ? " - " + a.pinCode : ""),
        a.country,
        a.phone ? "Phone: " + a.phone : "",
    ].filter(Boolean);
    addrLines.forEach((line, i) => doc.text(line, M + CW / 2 + 10, y + 16 + i * 14, { size: 9.5, bold: i === 0 }));

    y += 16 + Math.max(meta.length * 15, addrLines.length * 14) + 18;

    // ----- items table
    const cols = {
        no: { x: M + 6, w: 22 },
        name: { x: M + 34, w: 245 },
        qty: { x: M + 285, w: 40 },
        price: { x: M + 330, w: 80 },
        amount: { x: M + 415, w: CW - 415 - 6 },
    };

    const tableHeader = () => {
        doc.color(0.94, 0.93, 0.88);
        doc.rect(M, y, CW, 22);
        doc.color(0, 0, 0);
        const ty = y + 6;
        doc.text("#", cols.no.x, ty, { size: 9, bold: true });
        doc.text("Item", cols.name.x, ty, { size: 9, bold: true });
        doc.text("Qty", cols.qty.x, ty, { size: 9, bold: true, align: "right", width: cols.qty.w });
        doc.text("Unit price", cols.price.x, ty, { size: 9, bold: true, align: "right", width: cols.price.w });
        doc.text("Amount", cols.amount.x, ty, { size: 9, bold: true, align: "right", width: cols.amount.w });
        y += 28;
    };
    tableHeader();

    const newPage = () => { doc.addPage(); header(); y = 104; tableHeader(); };

    // Billed units = ordered - cancelled (approved returns are shown as a refund below the total).
    const active = order.items.filter((i) => qtyState(i).billed > 0);
    // A fully cancelled order has nothing billed; show its items anyway so the document is not empty.
    const billed = active.length ? active : order.items;

    billed.forEach((item, idx) => {
        const nameLines = wrapText(item.name + (item.brand ? " (" + item.brand + ")" : ""), 9.5, false, cols.name.w);
        const rowH = Math.max(nameLines.length * 13, 15) + 8;
        if (y + rowH > BOTTOM - 140) newPage();

        doc.text(String(idx + 1), cols.no.x, y, { size: 9.5 });
        nameLines.forEach((l, i) => doc.text(l, cols.name.x, y + i * 13, { size: 9.5 }));
        const billedQty = active.length ? qtyState(item).billed : item.quantity;
        doc.text(String(billedQty), cols.qty.x, y, { size: 9.5, align: "right", width: cols.qty.w });
        doc.text(money(item.price), cols.price.x, y, { size: 9.5, align: "right", width: cols.price.w });
        doc.text(money(item.price * billedQty), cols.amount.x, y, { size: 9.5, align: "right", width: cols.amount.w });
        y += rowH;
        doc.color(0.85, 0.85, 0.85);
        doc.line(M, y - 4, PAGE_W - M, y - 4, 0.4);
        doc.color(0, 0, 0);
    });

    // ----- totals
    if (y > BOTTOM - 150) newPage();
    y += 8;
    const totalsX = M + CW - 230;
    const rows = [["Total at regular price", money(order.mrpTotal)]];
    if (order.discount > 0) rows.push(["Discount", "-" + money(order.discount)]);
    rows.push(["Subtotal", money(order.subtotal)]);
    if (order.couponDiscount > 0) rows.push([`Coupon${order.couponCode ? " (" + order.couponCode + ")" : ""}`, "-" + money(order.couponDiscount)]);
    if (order.taxRate > 0) rows.push([`Tax (${order.taxRate}%)`, money(order.tax)]);
    rows.push(["Shipping", order.shipping === 0 ? "Free" : money(order.shipping)]);

    rows.forEach(([k, v]) => {
        doc.text(k, totalsX, y, { size: 10 });
        doc.text(v, totalsX, y, { size: 10, align: "right", width: 230 });
        y += 17;
    });
    doc.line(totalsX, y - 2, PAGE_W - M, y - 2, 0.8);
    y += 6;
    doc.color(...olive);
    doc.text("Grand total", totalsX, y, { size: 12, bold: true });
    doc.text(money(order.total), totalsX, y, { size: 12, bold: true, align: "right", width: 230 });
    doc.color(0, 0, 0);
    y += 12;

    if (order.refundTotal > 0) {
        doc.text("Refunded to wallet (returns)", totalsX, y, { size: 10 });
        doc.text("-" + money(order.refundTotal), totalsX, y, { size: 10, align: "right", width: 230 });
        y += 17;
    }
    y += 18;

    // ----- cancelled units (not billed)
    const cancelled = active.length ? order.items.filter((i) => qtyState(i).cancelled > 0) : [];
    if (cancelled.length) {
        if (y > BOTTOM - 60) newPage();
        doc.color(0.4, 0.4, 0.4);
        doc.text("CANCELLED UNITS (NOT BILLED)", M, y, { size: 8, bold: true });
        y += 14;
        cancelled.forEach((item) => {
            doc.text(`${item.name}  x${qtyState(item).cancelled}`, M, y, { size: 9 });
            y += 13;
        });
        doc.color(0, 0, 0);
        y += 8;
    }
    if (!active.length) {
        doc.color(0.7, 0.15, 0.15);
        doc.text("This order was cancelled. Nothing is payable.", M, y, { size: 10, bold: true });
        doc.color(0, 0, 0);
    }

    // ----- footer on the last page
    doc.color(0.45, 0.45, 0.45);
    doc.line(M, PAGE_H - 70, PAGE_W - M, PAGE_H - 70, 0.5);
    doc.text("Thank you for shopping with KIYARA JEWELS.", M, PAGE_H - 58, { size: 9, align: "center", width: CW });
    doc.text("This is a computer generated invoice and does not require a signature.", M, PAGE_H - 44, { size: 8, align: "center", width: CW });

    return doc.toBuffer();
};

module.exports = { buildInvoicePdf, PdfDoc, PAGE_W, PAGE_H };
