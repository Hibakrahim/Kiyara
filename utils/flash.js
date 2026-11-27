/**
 * Post/Redirect/Get helper. A failed form POST must NOT render a page
 * directly (that makes the browser ask "Confirm form resubmission" on
 * back/refresh). Instead the controller stores the errors/typed values
 * here, redirects, and the GET handler for that page picks them up once.
 */
const redirectWithFlash = (req, res, url, data = {}) => {
    req.session.flash = { page: url.split("?")[0], data };
    req.session.save(() => res.redirect(url));
};

/** Returns the flash data meant for the current page (and clears it), else {}. */
const takeFlash = (req) => {
    const flash = req.session && req.session.flash;
    if (!flash) return {};
    delete req.session.flash;
    return flash.page === req.path ? flash.data || {} : {};
};

module.exports = { redirectWithFlash, takeFlash };
