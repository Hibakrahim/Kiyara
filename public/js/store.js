/* Storefront shared behaviour: toasts, add to bag, wishlist hearts. */
(function () {
    const stack = document.getElementById("toastStack");

    window.toast = function (message, type) {
        if (!stack) return;
        const el = document.createElement("div");
        el.className = "toast " + (type === "error" ? "toast-error" : "toast-success");
        el.textContent = message;
        stack.appendChild(el);
        setTimeout(() => el.classList.add("hide"), 3000);
        setTimeout(() => el.remove(), 3500);
    };

    window.formatMoney = function (n) {
        const v = Number(n) || 0;
        return "$" + v.toLocaleString("en-US", {
            minimumFractionDigits: Number.isInteger(v) ? 0 : 2,
            maximumFractionDigits: 2,
        });
    };

    /**
     * JSON POST that understands the server's standard failure replies:
     *  - 401 LOGIN_REQUIRED  -> send the guest to the login page
     *  - UNAVAILABLE         -> product was blocked/unlisted/deleted: handled by markUnavailable() IN PLACE
     *                           (no redirect). A reply that still carries a redirect is honoured.
     */
    window.requestJson = async function (method, url, body) {
        let res;
        try {
            res = await fetch(url, {
                method: method,
                headers: { "Content-Type": "application/json", "X-Requested-With": "XMLHttpRequest" },
                body: method === "DELETE" ? undefined : JSON.stringify(body || {}),
            });
        } catch (e) {
            window.toast("Network error. Please try again.", "error");
            return { success: false, handled: true };
        }

        let data;
        try { data = await res.json(); } catch (e) { data = { success: false, message: "Something went wrong" }; }

        if (res.status === 401 && data.redirect) {
            window.toast(data.message || "Please log in to continue", "error");
            setTimeout(() => (window.location.href = data.redirect), 700);
            return Object.assign(data, { handled: true });
        }
        if (data.code === "UNAVAILABLE" && data.redirect) {
            window.toast(data.message, "error");
            setTimeout(() => (window.location.href = data.redirect), 1000);
            return Object.assign(data, { handled: true });
        }
        return data;
    };

    /**
     * A product turned out to be blocked / unavailable. The customer stays where they are: every
     * add-to-bag button for it is disabled and pages (e.g. the product page) show their own banner.
     */
    window.markUnavailable = function (productId, message) {
        window.toast(message || "This product is currently unavailable", "error");
        document.querySelectorAll('[data-add-to-cart][data-id="' + productId + '"]').forEach((b) => {
            b.disabled = true;
            if (!b.classList.contains("btn-primary")) b.textContent = "Unavailable";
            const card = b.closest(".product-card");
            if (card) card.classList.add("is-unavailable");
        });
        document.dispatchEvent(new CustomEvent("product:unavailable", { detail: { productId: productId, message: message } }));
    };

    window.postJson = function (url, body) {
        return window.requestJson("POST", url, body);
    };

    window.setCount = function (selector, count) {
        document.querySelectorAll(selector).forEach((el) => {
            el.textContent = count;
            el.hidden = !(count > 0);
        });
    };

    function setHearts(productId, active) {
        document.querySelectorAll('[data-wishlist-toggle][data-id="' + productId + '"]').forEach((b) => b.classList.toggle("active", active));
    }

    function dropWishlistCard(productId) {
        const card = document.querySelector('.wishlist-item[data-product-id="' + productId + '"]');
        if (!card) return;
        card.remove();
        if (!document.querySelector(".wishlist-item")) window.location.reload();
    }

    document.addEventListener("click", async (e) => {
        // ----- Add to bag -----
        const addBtn = e.target.closest("[data-add-to-cart]");
        if (addBtn) {
            if (addBtn.disabled) return;
            const id = addBtn.dataset.id;
            let quantity = 1;
            if (addBtn.dataset.qtySource) {
                const src = document.querySelector(addBtn.dataset.qtySource);
                if (src) quantity = Number(src.value) || 1;
            }

            addBtn.disabled = true;
            const data = await window.requestJson("POST", "/cart/items", { productId: id, quantity: quantity });
            addBtn.disabled = false;
            if (data.handled) return;

            if (data.success) {
                window.toast(data.message);
                window.setCount("[data-cart-count]", data.cartCount);
                // Added to bag -> it left the wishlist on the server; mirror that here.
                setHearts(id, false);
                window.setCount("[data-wishlist-count]", data.wishlistCount);
                dropWishlistCard(id);
                document.dispatchEvent(new CustomEvent("cart:added", { detail: data }));
            } else if (data.code === "UNAVAILABLE") {
                window.markUnavailable(id, data.message);
            } else {
                window.toast(data.message || "Could not add to bag", "error");
                if (data.cartCount !== undefined) window.setCount("[data-cart-count]", data.cartCount);
                if (data.code === "OUT_OF_STOCK") setTimeout(() => window.location.reload(), 1200);
            }
            return;
        }

        // ----- Wishlist heart -----
        const heart = e.target.closest("[data-wishlist-toggle]");
        if (heart) {
            e.preventDefault();
            const id = heart.dataset.id;
            // Proper verbs: POST adds, DELETE removes (the heart's state decides which)
            const data = heart.classList.contains("active")
                ? await window.requestJson("DELETE", "/wishlist/" + id)
                : await window.requestJson("POST", "/wishlist", { productId: id });
            if (data.handled) return;

            if (data.success) {
                setHearts(id, data.inWishlist);
                window.setCount("[data-wishlist-count]", data.count);
                window.toast(data.message);
                if (!data.inWishlist) dropWishlistCard(id);
            } else if (data.code === "UNAVAILABLE") {
                window.markUnavailable(id, data.message);
            } else {
                window.toast(data.message || "Could not update wishlist", "error");
            }
            return;
        }

        // ----- Remove from wishlist (wishlist page) -----
        const rm = e.target.closest("[data-wishlist-remove]");
        if (rm) {
            const id = rm.dataset.id;
            const data = await window.requestJson("DELETE", "/wishlist/" + id);
            if (data.handled) return;
            if (data.success) {
                window.setCount("[data-wishlist-count]", data.count);
                window.toast(data.message);
                dropWishlistCard(id);
            }
        }
    });
})();
