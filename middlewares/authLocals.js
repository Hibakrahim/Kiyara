/** Makes the login state available to all templates. */
const authLocals = (req, res, next) => {
    res.locals.isLoggedIn = req.path.startsWith("/admin") ? !!req.session.adminId : !!req.session.userId;
    next();
};

module.exports = authLocals;
