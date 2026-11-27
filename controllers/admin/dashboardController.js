const { getDashboard, getSalesChart } = require("../../services/admin/reportService");

// GET /admin/dashboard?chart=monthly
const loadDashboard = async (req, res) => {
    try {
        const data = await getDashboard(req.query.chart);
        res.render("admin/dashboard", { title: "Dashboard", ...data });
    } catch (error) {
        console.error("Dashboard Error:", error);
        res.status(500).send("Something went wrong");
    }
};

// GET /admin/dashboard/chart?filter=weekly - JSON for switching the chart without reloading
const chartData = async (req, res) => {
    try {
        res.json({ success: true, ...(await getSalesChart(req.query.filter)) });
    } catch (error) {
        console.error("Chart Error:", error);
        res.status(500).json({ success: false, message: "Could not load the chart" });
    }
};

module.exports = { loadDashboard, chartData };
