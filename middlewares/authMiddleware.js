const User = require("../models/user/userModel");

/**
 * Protects user routes. Because the user session and the admin session
 * now live in two completely separate cookies (see config/session.js),
 * req.session here can only ever be the user session - there is no
 * cross-contamination to defend against, unlike a shared-session setup.
 */
const userAuth = async (req, res, next) => {
    // fetch() calls (add to cart, wishlist...) send X-Requested-With and expect JSON,
    // not an HTML redirect to the login page.
    const denyJson = (message) => res.status(401).json({ success: false, code: "LOGIN_REQUIRED", message, redirect: "/login" });

    try {
        if (!req.session || !req.session.userId) {
            return req.xhr ? denyJson("Please log in to continue") : res.redirect("/login");
        }

        const user = await User.findById(req.session.userId);

        if (!user) {
            req.session.destroy(() => (req.xhr ? denyJson("Please log in to continue") : res.redirect("/login")));
            return;
        }

        if (!user.isActive) {
            req.session.destroy(() => {
                if (req.xhr) return denyJson("Your account has been blocked by admin.");
                return res.render("user/login", {
                    title: "Login",
                    errors: { general: "Your account has been blocked by admin. Please contact support." },
                    formData: {},
                });
            });
            return;
        }

        req.user = user;
        res.locals.user = user;
        next();
    } catch (error) {
        console.error("User Auth Middleware Error:", error);
        res.status(500).send("Internal Server Error");
    }
};

/**
 * Protects admin routes. Ensures admin is authenticated, holds the ADMIN
 * role, and the account is still active.
 */
const adminAuth = async (req, res, next) => {
    try {
        if (!req.session || !req.session.adminId) {
            return res.redirect("/admin/login");
        }

        const admin = await User.findById(req.session.adminId);

        if (!admin || admin.role !== "ADMIN") {
            req.session.destroy(() => res.redirect("/admin/login"));
            return;
        }

        if (!admin.isActive) {
            req.session.destroy(() => {
                return res.render("admin/login", {
                    title: "Admin Login",
                    error: "This admin account is disabled.",
                });
            });
            return;
        }

        req.admin = admin;
        res.locals.admin = admin;
        next();
    } catch (error) {
        console.error("Admin Auth Middleware Error:", error);
        res.status(500).send("Internal Server Error");
    }
};

/** Guest-only user routes (login, signup) redirect logged-in users home. */
const isGuest = (req, res, next) => {
    if (req.session && req.session.userId) {
        return res.redirect("/");
    }
    next();
};

/** Guest-only admin routes (admin login) redirect logged-in admins to the dashboard. */
const isAdminGuest = (req, res, next) => {
    if (req.session && req.session.adminId) {
        return res.redirect("/admin/dashboard");
    }
    next();
};

module.exports = {
    userAuth,
    adminAuth,
    isGuest,
    isAdminGuest,
};
