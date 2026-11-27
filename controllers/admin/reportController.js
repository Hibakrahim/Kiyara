const { getSalesReport } = require("../../services/admin/reportService");
const { buildSalesReportPdf, buildSalesReportXlsx } = require("../../utils/reportExport");

// GET /admin/sales-report?period=weekly&from=&to=&page=
const loadReport = async (req, res) => {
    try {
        const report = await getSalesReport({ period: req.query.period, from: req.query.from, to: req.query.to, page: req.query.page });
        res.render("admin/sales-report", { title: "Sales Report", report, query: { period: req.query.period || "daily", from: req.query.from || "", to: req.query.to || "" } });
    } catch (error) {
        console.error("Sales Report Error:", error);
        res.status(500).send("Something went wrong");
    }
};

// GET /admin/sales-report/download?format=pdf|excel&period=...  (the whole range, not just one page)
const downloadReport = async (req, res) => {
    try {
        const report = await getSalesReport({ period: req.query.period, from: req.query.from, to: req.query.to, all: true });
        if (report.error) return res.status(400).send(report.error);

        const stamp = `${report.from}_to_${report.to}`;
        if (req.query.format === "excel") {
            res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
            res.setHeader("Content-Disposition", `attachment; filename="kiyara-sales-${stamp}.xlsx"`);
            return res.send(buildSalesReportXlsx(report));
        }
        if (req.query.format === "pdf") {
            res.setHeader("Content-Type", "application/pdf");
            res.setHeader("Content-Disposition", `attachment; filename="kiyara-sales-${stamp}.pdf"`);
            return res.send(buildSalesReportPdf(report));
        }
        res.status(400).send("Unknown format");
    } catch (error) {
        console.error("Report Download Error:", error);
        res.status(500).send("Could not create the report");
    }
};

module.exports = { loadReport, downloadReport };
