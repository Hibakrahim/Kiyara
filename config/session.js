const session = require("express-session");
// const MongoStore = require("connect-mongo");
const MongoStore = require("connect-mongo").default;
/**
 * KIYARA keeps the admin and user session completely separate — different
 * cookie name, different secret, different Mongo session collection — so
 * a single browser can be logged in as a user AND as an admin at the same
 * time (e.g. two tabs), instead of one login silently kicking the other
 * one out the way a single shared session object would.
 *
 * Which one applies to a given request is decided in app.js purely by
 * path (/admin/* gets the admin session, everything else gets the user
 * session) - see the `sessionRouter` middleware there.
 */

const userSession = session({
    name: "kiyara.sid",
    secret: process.env.USER_SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    store: MongoStore.create({
        mongoUrl: process.env.MONGO_URI,
        collectionName: "user_sessions",
    }),
    cookie: {
        maxAge: 1000 * 60 * 60 * 24 * 7, // 7 days
        httpOnly: true,
        secure: false, // set to true once served over HTTPS in production
        sameSite: "lax",
    },
});

const adminSession = session({
    name: "kiyara.admin.sid",
    secret: process.env.ADMIN_SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    store: MongoStore.create({
        mongoUrl: process.env.MONGO_URI,
        collectionName: "admin_sessions",
    }),
    cookie: {
        maxAge: 1000 * 60 * 60 * 8, // 8 hours
        httpOnly: true,
        secure: false,
        sameSite: "lax",
        path: "/admin",
    },
});

module.exports = { userSession, adminSession };
