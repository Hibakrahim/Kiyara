// Escapes user input so it can be used safely inside a RegExp (search boxes).
module.exports = (value = "") => String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
