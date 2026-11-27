/**
 * Prevent the browser's back/forward cache (bfcache) from showing stale
 * login/dashboard pages after login or logout.
 */
const noCache = (req, res, next) => {
    res.set("Cache-Control", "no-store, no-cache, must-revalidate, private");
    res.set("Pragma", "no-cache");
    next();
};

module.exports = noCache;
