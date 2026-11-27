/* Product details page: gallery + zoom, quantity stepper, review form. */
(function () {
    // ---------- Gallery ----------
    const wrap = document.getElementById("zoomWrap");
    const main = document.getElementById("mainImage");

    document.querySelectorAll(".thumb-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
            main.src = btn.dataset.src;
            document.querySelectorAll(".thumb-btn").forEach((b) => b.classList.remove("active"));
            btn.classList.add("active");
            wrap.classList.remove("zoomed");
            main.style.transformOrigin = "center center";
        });
    });

    // ---------- Zoom: follows the cursor on desktop, tap to toggle on touch ----------
    if (wrap && main) {
        const isTouch = window.matchMedia("(hover: none)").matches;

        function moveOrigin(clientX, clientY) {
            const rect = wrap.getBoundingClientRect();
            const x = ((clientX - rect.left) / rect.width) * 100;
            const y = ((clientY - rect.top) / rect.height) * 100;
            main.style.transformOrigin = x + "% " + y + "%";
        }

        if (!isTouch) {
            wrap.addEventListener("mouseenter", () => wrap.classList.add("zoomed"));
            wrap.addEventListener("mouseleave", () => {
                wrap.classList.remove("zoomed");
                main.style.transformOrigin = "center center";
            });
            wrap.addEventListener("mousemove", (e) => moveOrigin(e.clientX, e.clientY));
        } else {
            wrap.addEventListener("click", (e) => {
                wrap.classList.toggle("zoomed");
                moveOrigin(e.clientX, e.clientY);
            });
            wrap.addEventListener("touchmove", (e) => {
                if (!wrap.classList.contains("zoomed")) return;
                const t = e.touches[0];
                moveOrigin(t.clientX, t.clientY);
            }, { passive: true });
        }
    }

    // ---------- Quantity stepper (capped by stock and the per-order limit) ----------
    const stepper = document.getElementById("qtyStepper");
    if (stepper) {
        const input = document.getElementById("qtyInput");
        const minus = document.getElementById("qtyMinus");
        const plus = document.getElementById("qtyPlus");
        const max = Number(stepper.dataset.max) || 1;

        function sync() {
            const v = Number(input.value);
            minus.disabled = v <= 1;
            plus.disabled = v >= max;
        }
        minus.addEventListener("click", () => { input.value = Math.max(1, Number(input.value) - 1); sync(); });
        plus.addEventListener("click", () => {
            if (Number(input.value) >= max) {
                window.toast("You can buy at most " + max + " of this piece per order", "error");
                return;
            }
            input.value = Number(input.value) + 1;
            sync();
        });
        sync();
    }

    // ---------- Live availability ----------
    // If an admin blocks (or removes) this product, or its stock changes, while the customer is looking at the
    // page, they stay right here and see a clear message - they are never redirected to the shop.
    const root = document.querySelector(".pdp[data-product-id]");
    const banner = document.getElementById("unavailableBanner");
    if (root && banner) {
        const productId = root.dataset.productId;
        const initiallySoldOut = root.dataset.soldOut === "1";
        let unavailable = false;
        let timer = null;

        function showUnavailable(message, silent) {
            const first = !unavailable;
            unavailable = true;
            document.getElementById("unavailableText").textContent = message || "This product is currently unavailable.";
            banner.hidden = false;
            root.classList.add("is-unavailable");
            root.querySelectorAll(".pdp-actions button, .qty-row button").forEach((b) => { b.disabled = true; });
            if (first) {
                if (!silent) window.toast(message || "This product is currently unavailable", "error");
                banner.scrollIntoView({ behavior: "smooth", block: "center" });
            }
        }

        async function checkAvailability() {
            if (document.hidden) return;
            let data;
            try {
                const res = await fetch("/products/" + productId + "/availability", { headers: { Accept: "application/json" }, cache: "no-store" });
                if (!res.ok) return;
                data = await res.json();
            } catch (e) {
                return; // offline / server hiccup: never mark a product unavailable because a check failed
            }

            if (!data.available) {
                showUnavailable(data.message);
            } else if (unavailable || data.soldOut !== initiallySoldOut) {
                // it came back, or sold out / restocked: reload once so the page shows the real state
                window.location.reload();
            }
        }

        document.addEventListener("product:unavailable", (e) => {
            if (!e.detail || String(e.detail.productId) === productId) showUnavailable(e.detail && e.detail.message, true); // the caller already toasted
        });

        timer = setInterval(checkAvailability, 10000);
        document.addEventListener("visibilitychange", () => { if (!document.hidden) checkAvailability(); });
        window.addEventListener("focus", checkAvailability);
        window.addEventListener("pagehide", () => clearInterval(timer));
    }

    // ---------- Review form ----------
    const form = document.getElementById("reviewForm");
    if (form) {
        const errorEl = document.getElementById("reviewError");
        form.addEventListener("submit", async (e) => {
            e.preventDefault();
            errorEl.textContent = "";

            const rating = form.querySelector('input[name="rating"]:checked');
            if (!rating) { errorEl.textContent = "Please choose a star rating"; return; }

            const data = await window.requestJson("PUT", "/products/" + form.dataset.productId + "/reviews", {
                rating: rating.value,
                comment: form.elements.comment.value,
            });
            if (data.handled) return;

            if (data.success) {
                window.toast(data.message);
                setTimeout(() => window.location.reload(), 700);
            } else if (data.code === "UNAVAILABLE") {
                window.markUnavailable(form.dataset.productId, data.message);
            } else {
                errorEl.textContent = data.message || "Could not save your review";
            }
        });
    }
})();
