const { userSession, adminSession } = require("../config/session");

/**
 * Route every request to its own, completely separate session: the admin
 * session (its own cookie) for anything under /admin, and the user
 * session (a different cookie) for everything else. This is what lets a
 * single browser stay logged in as a customer and as an admin at once.
 */
const sessionRouter = (req, res, next) => {
    if (req.path.startsWith("/admin")) {
        return adminSession(req, res, next);
    }
    return userSession(req, res, next);
};

module.exports = sessionRouter;
