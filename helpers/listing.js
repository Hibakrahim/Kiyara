/**
 * Builds a /products URL that keeps the current search/sort/filter state
 * and applies the given overrides. Used by the listing page so that
 * search + sort + filter + pagination always work together.
 */
const LISTING_KEYS = ["search", "category", "minPrice", "maxPrice", "brand", "sort", "page"];

const buildListingUrl = (current = {}, overrides = {}) => {
    const merged = { ...current, ...overrides };
    const params = new URLSearchParams();

    LISTING_KEYS.forEach((key) => {
        const value = merged[key];
        if (value === undefined || value === null || value === "") return;
        if (key === "page" && Number(value) <= 1) return;
        if (key === "sort" && value === "newest") return;
        params.set(key, value);
    });

    const qs = params.toString();
    return qs ? `/products?${qs}` : "/products";
};

module.exports = { buildListingUrl };
