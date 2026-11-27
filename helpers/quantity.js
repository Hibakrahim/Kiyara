/**
 * Strict whole-number quantity parsing, shared by the cart, cancel and return flows.
 * Accepts 3, "3" and " 3 "; rejects "3abc", 1.5, -1, "", null, true and anything out of range.
 * Returns { ok: true, value } or { ok: false, message }.
 */
const parseQuantity = (raw, { min = 1, max = Infinity, label = "Quantity" } = {}) => {
    const bad = (message) => ({ ok: false, message });

    let value = raw;
    if (typeof value === "string") value = value.trim();
    if (value === "" || value === null || value === undefined || typeof value === "boolean") {
        return bad(`${label} is required`);
    }
    if (typeof value === "string" && !/^\d+$/.test(value)) return bad(`${label} must be a whole number`);

    const n = Number(value);
    if (!Number.isInteger(n)) return bad(`${label} must be a whole number`);
    if (n < min) return bad(`${label} must be at least ${min}`);
    if (n > max) return bad(`${label} cannot be more than ${max}`);

    return { ok: true, value: n };
};

module.exports = { parseQuantity };
