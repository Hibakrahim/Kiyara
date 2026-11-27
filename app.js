const express = require("express");
const dotenv = require("dotenv");
dotenv.config(); // must run before any config file reads process.env

const path = require("path");

const connectDB = require("./config/db");

const adminRoute = require("./routes/admin/adminRoute");
const userRoute = require("./routes/user/userRoute");

const passport = require("./config/passport");
const sessionRouter = require("./middlewares/sessionRouter");
const authLocals = require("./middlewares/authLocals");
const storeLocals = require("./middlewares/storeLocals");
const noCache = require("./middlewares/noCache");
const methodOverride = require("./middlewares/methodOverride");

const app = express();

// Currency formatter available in every EJS view: money(1990) -> "$1,990", money(19.5) -> "$19.50"
app.locals.money = (n) => {
    const value = Number(n) || 0;
    return "$" + value.toLocaleString("en-US", {
        minimumFractionDigits: Number.isInteger(value) ? 0 : 2,
        maximumFractionDigits: 2,
    });
};

// Order status labels for every EJS view
const { STATUS_LABELS, CUSTOMER_CANCELLABLE } = require("./config/orderStatus");
app.locals.STATUS_LABELS = STATUS_LABELS;
app.locals.CUSTOMER_CANCELLABLE = CUSTOMER_CANCELLABLE;

// Per-quantity order helpers for the order pages (cancelled / returned / returnable units, status badge)
const { qtyState, displayStatus } = require("./helpers/orderItems");
app.locals.qtyState = qtyState;
app.locals.orderBadge = displayStatus;

// Connect Database
connectDB();

// Static files first, so CSS/JS/images never create a session or touch the DB
app.use(express.static(path.join(__dirname, "public")));

// Body parsers
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Separate admin / user sessions (see middlewares/sessionRouter.js)
app.use(sessionRouter);

app.use(passport.initialize());

// Forms send PUT / PATCH / DELETE as POST + ?_method=...
app.use(methodOverride);

// Make session data available to all templates
app.use(authLocals);

// Header data for storefront pages: category nav, bag/wishlist counters
app.use(storeLocals);

// No bfcache for login/dashboard pages
app.use(noCache);

// View Engine
app.set("view engine", "ejs");

// Routes
app.use("/", userRoute);
app.use("/admin", adminRoute);

// 404
app.use((req, res) => {
    res.status(404).send("Page not found");
});

// Offers start and expire on their own: refresh product prices every few minutes. Online payments that were left
// half-way (browser closed) are failed after a while so the reserved stock goes back on sale.
const { refreshPrices } = require("./services/admin/offerService");
const { sweepStalePayments } = require("./services/user/paymentService");
const runHousekeeping = async () => {
    try {
        await refreshPrices();
        await sweepStalePayments();
    } catch (error) {
        console.error("Housekeeping error:", error.message);
    }
};
setTimeout(runHousekeeping, 5000).unref();
setInterval(runHousekeeping, 5 * 60 * 1000).unref();

app.listen(process.env.PORT || 3000, () => {
    console.log(`Server running on http://localhost:${process.env.PORT || 3000}`);
});
