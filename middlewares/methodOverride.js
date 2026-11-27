/**
 * HTML forms can only send GET and POST. To use the proper verb
 * (PUT / PATCH / DELETE) a form posts to  `/url?_method=PUT`  and this
 * middleware rewrites the method before routing. It reads the query string
 * (not the body) so it also works for multipart/form-data forms.
 */
const ALLOWED = ["PUT", "PATCH", "DELETE"];

const methodOverride = (req, res, next) => {
    if (req.method === "POST" && req.query && req.query._method) {
        const method = String(req.query._method).toUpperCase();
        if (ALLOWED.includes(method)) req.method = method;
    }
    next();
};

module.exports = methodOverride;
