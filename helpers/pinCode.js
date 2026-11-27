/**
 * Pin code validation (India: 6-digit PIN).
 *
 * Checks, in order:
 *  1. exactly 6 digits (spaces around it are ignored, anything else is rejected)
 *  2. the first digit is 1-9 (no Indian PIN starts with 0)
 *  3. not an obvious dummy value (000000-style repeats, 123456, 654321)
 *  4. when the country is India and the state is one we recognise, the first
 *     two digits must belong to that state's postal circle
 *     (e.g. 682001 is Kerala, so it is rejected for Tamil Nadu)
 *
 * Step 4 is a consistency check, not a full postal database lookup: an
 * unknown state name or a non-Indian country simply skips it.
 */

const PIN_FORMAT = /^[0-9]{6}$/;

// First two digits of the PIN -> the states / union territories that use them.
// Ranges are deliberately generous at the borders (e.g. Chandigarh shares 16 with Punjab).
const range = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

const STATE_PREFIXES = {
    "andaman and nicobar islands": [74],
    "andhra pradesh": range(50, 53),
    "arunachal pradesh": [79],
    assam: [78],
    bihar: [80, 81, 82, 84, 85],
    chandigarh: [16],
    chhattisgarh: [49],
    "dadra and nagar haveli and daman and diu": [39],
    delhi: [11],
    goa: [40],
    gujarat: range(36, 39),
    haryana: [12, 13],
    "himachal pradesh": [17],
    "jammu and kashmir": [18, 19],
    jharkhand: [81, 82, 83],
    karnataka: range(56, 59),
    kerala: range(67, 69),
    ladakh: [19],
    lakshadweep: [68],
    "madhya pradesh": range(45, 48),
    maharashtra: range(40, 44),
    manipur: [79],
    meghalaya: [79],
    mizoram: [79],
    nagaland: [79],
    odisha: range(75, 77),
    puducherry: [53, 60, 67],
    punjab: range(14, 16),
    rajasthan: range(30, 34),
    sikkim: [73],
    "tamil nadu": range(60, 64),
    telangana: [50],
    tripura: [79],
    "uttar pradesh": range(20, 28),
    uttarakhand: range(24, 26),
    "west bengal": range(70, 74),
};

const STATE_ALIASES = {
    orissa: "odisha",
    pondicherry: "puducherry",
    "new delhi": "delhi",
    "nct of delhi": "delhi",
    "national capital territory of delhi": "delhi",
    "jammu kashmir": "jammu and kashmir",
    "j and k": "jammu and kashmir",
    "andaman nicobar islands": "andaman and nicobar islands",
    "andaman and nicobar": "andaman and nicobar islands",
    "dadra and nagar haveli": "dadra and nagar haveli and daman and diu",
    "daman and diu": "dadra and nagar haveli and daman and diu",
    uttaranchal: "uttarakhand",
    "tamilnadu": "tamil nadu",
};

const normalise = (value) =>
    String(value || "")
        .toLowerCase()
        .replace(/&/g, " and ")
        .replace(/[^a-z\s]/g, " ")
        .replace(/\s+/g, " ")
        .trim();

const isIndia = (country) => ["india", "in", "bharat", "republic of india"].includes(normalise(country));

const findStatePrefixes = (state) => {
    const key = normalise(state);
    return STATE_PREFIXES[STATE_ALIASES[key] || key] || null;
};

const looksFake = (pin) => /^(\d)\1{5}$/.test(pin) || pin === "123456" || pin === "654321";

/** Returns an error message, or null when the pin code is acceptable. */
const validatePinCode = (value, { state = "", country = "" } = {}) => {
    const pin = String(value === undefined || value === null ? "" : value).trim();

    if (!pin) return "Pin code is required";
    if (!PIN_FORMAT.test(pin)) return "Pin code must be exactly 6 digits";
    if (pin[0] === "0") return "Pin code cannot start with 0";
    if (looksFake(pin)) return "Please enter a real pin code";

    if (isIndia(country)) {
        const allowed = findStatePrefixes(state);
        if (allowed && !allowed.includes(Number(pin.slice(0, 2)))) {
            return `Pin code ${pin} does not belong to ${String(state).trim()}. Please check the pin code or the state`;
        }
    }
    return null;
};

module.exports = { validatePinCode, PIN_FORMAT };
