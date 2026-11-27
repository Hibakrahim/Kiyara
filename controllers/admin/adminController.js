const { getUsers, toggleUserStatus, adminLogin } = require("../../services/admin/adminService");
const { redirectWithFlash, takeFlash } = require("../../utils/flash");

const loadLogin = (req, res) => {
    res.render("admin/login", {
        title: "Admin Login",
        error: takeFlash(req).error || null,
    });
};

const loginController = async (req, res) => {
    try {
        const { email, password } = req.body;

        if (!email || !password) {
            return redirectWithFlash(req, res, "/admin/login", { error: "Email and password are required" });
        }

        const result = await adminLogin({ email, password });

        if (!result.success) {
            return redirectWithFlash(req, res, "/admin/login", { error: result.message });
        }

        req.session.adminId = result.admin._id;

        return req.session.save(() => {
            res.redirect("/admin/dashboard");
        });
    } catch (error) {
        console.error("Admin Login Error:", error);
        return redirectWithFlash(req, res, "/admin/login", { error: "Something went wrong. Please try again." });
    }
};

const logoutController = (req, res) => {
    req.session.destroy(() => res.redirect("/admin/login"));
};

const loadUsers = async (req, res) => {
    try {
        const search = req.query.search || "";
        const status = req.query.status || "all";
        const page = Number(req.query.page) || 1;

        const result = await getUsers({ search, status, page, limit: 10});

        const viewData = {
            title: "User Management",
            users: result.users,
            search,
            status,
            currentPage: result.currentPage,
            totalPages: result.totalPages,
            totalUsers: result.totalUsers,
        };

        // AJAX request (search / filter / pagination) -> only the table fragment,
        // so the search box keeps focus while typing.
        if (req.xhr) return res.render("admin/partials/userTable", viewData);

        res.render("admin/users", viewData);
    } catch (error) {
        console.error("Load Users Error:", error);
        res.status(500).send("Something went wrong");
    }
};

const toggleUserStatusController = async (req, res) => {
    try {
        const { userId } = req.params;
        const { search = "", status = "all", page = 1 } = req.body;

        const result = await toggleUserStatus(userId);

        if (!result.success) {
            return req.xhr ? res.status(404).json(result) : res.status(404).send(result.message);
        }

        if (req.xhr) return res.json(result);

        const params = new URLSearchParams({ search, status, page });
        res.redirect(`/admin/users?${params.toString()}`);
    } catch (error) {
        console.error("Toggle User Error:", error);
        res.status(500).send("Something went wrong");
    }
};

module.exports = {
    loadLogin,
    loginController,
    logoutController,
    loadUsers,
    toggleUserStatusController,
};
