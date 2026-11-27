/** Public base URL of the site (used for payment return links and invite links). Set APP_URL in .env behind a proxy / in production. */
const getOrigin = (req) => (process.env.APP_URL || `${req.protocol}://${req.get("host")}`).replace(/\/+$/, "");

module.exports = { getOrigin };
