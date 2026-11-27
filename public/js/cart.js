/* Cart page: +/- quantity, remove, with live totals and checkout gating. */
(function () {
    const list = document.getElementById("cartItems");
    if (!list) return;

    const checkoutBtn = document.getElementById("checkoutBtn");
    const blockedMsg = document.getElementById("checkoutBlocked");

    // The "disabled" checkout link must not navigate.
    checkoutBtn.addEventListener("click", (e) => {
        if (checkoutBtn.classList.contains("is-disabled")) {
            e.preventDefault();
            window.toast("Remove or adjust unavailable items to continue", "error");
        }
    });

    function applySummary(cart) {
        let needsReload = false;

        cart.items.forEach((item) => {
            const row = list.querySelector('.cart-row[data-product-id="' + item.productId + '"]');
            if (!row) return;

            // The row layout (messages, disabled state) depends on status; if it
            // changed (e.g. stock now fine), re-render the page from the server.
            if (row.dataset.status !== item.status) needsReload = true;

            row.querySelector("[data-qty]").value = item.quantity;
            row.querySelector("[data-line-total]").textContent = item.status === "OK" ? window.formatMoney(item.lineTotal) : "—";
            row.querySelector('[data-cart-action="dec"]').disabled = item.quantity <= 1 || item.status === "UNAVAILABLE" || item.status === "OUT_OF_STOCK";
            row.querySelector('[data-cart-action="inc"]').disabled = item.status !== "OK" || item.quantity >= item.maxQty;
        });

        document.getElementById("sumItems").textContent = cart.itemCount;
        document.getElementById("sumSubtotal").textContent = window.formatMoney(cart.subtotal);
        document.getElementById("sumSavings").textContent = window.formatMoney(cart.savings);
        document.getElementById("sumSavingsRow").hidden = !(cart.savings > 0);

        checkoutBtn.classList.toggle("is-disabled", !cart.canCheckout);
        blockedMsg.hidden = cart.canCheckout;

        if (needsReload) window.location.reload();
    }

    list.addEventListener("click", async (e) => {
        const btn = e.target.closest("[data-cart-action]");
        if (!btn || btn.disabled) return;

        const row = btn.closest(".cart-row");
        const productId = row.dataset.productId;
        const action = btn.dataset.cartAction;

        if (action === "remove") {
            if (!window.confirm("Remove this item from your bag?")) return;

            const data = await window.requestJson("DELETE", "/cart/items/" + productId);
            if (data.handled) return;
            if (!data.success) { window.toast(data.message || "Could not remove item", "error"); return; }

            window.toast(data.message);
            window.setCount("[data-cart-count]", data.cartCount);
            row.remove();
            if (!list.querySelector(".cart-row")) { window.location.reload(); return; }
            applySummary(data.cart);
            return;
        }

        btn.disabled = true;
        const data = await window.requestJson("PATCH", "/cart/items/" + productId, { action: action });
        if (data.handled) return;

        if (data.success) {
            window.setCount("[data-cart-count]", data.cartCount);
            applySummary(data.cart);
        } else {
            window.toast(data.message || "Could not update quantity", "error");
            btn.disabled = false;
            // Stock changed under us: refresh so the row shows its real state.
            if (data.code === "OUT_OF_STOCK" || data.code === "INSUFFICIENT_STOCK" || data.code === "UNAVAILABLE") setTimeout(() => window.location.reload(), 1200);
        }
    });
})();
