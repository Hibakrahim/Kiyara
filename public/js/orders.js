/* Order details page: cancel the order or some units of one item (reason optional),
   return some units of one item or everything (reason required). */
(function () {
    const page = document.getElementById("orderPage");
    if (!page) return;
    const orderId = page.dataset.orderId;

    function fillQty(select, max) {
        select.innerHTML = "";
        for (let i = 1; i <= max; i++) {
            const opt = document.createElement("option");
            opt.value = String(i);
            opt.textContent = String(i);
            select.appendChild(opt);
        }
        select.value = String(max);
    }

    // ---------- cancel ----------
    const cancelModal = document.getElementById("cancelModal");
    const cancelReason = document.getElementById("cancelReason");
    const cancelError = document.getElementById("cancelError");
    const cancelConfirm = document.getElementById("cancelConfirm");
    const cancelQtyRow = document.getElementById("cancelQtyRow");
    const cancelQty = document.getElementById("cancelQty");
    let cancelTarget = null; // null = whole order, otherwise { itemId, max }

    function openCancel(item) {
        cancelTarget = item || null;
        document.getElementById("cancelTitle").textContent = item ? "Cancel items" : "Cancel order?";
        document.getElementById("cancelBody").textContent = item
            ? '"' + item.name + '" - the cancelled units go back to stock.'
            : "Every item that is still in this order will be cancelled and go back to stock. This can't be undone.";
        cancelQtyRow.hidden = !item;
        if (item) {
            fillQty(cancelQty, item.max);
            document.getElementById("cancelQtyHint").textContent = "of " + item.max + " available to cancel";
        }
        cancelReason.value = "";
        cancelError.textContent = "";
        cancelModal.classList.add("open");
    }
    const closeCancel = () => cancelModal.classList.remove("open");

    const cancelOrderBtn = document.getElementById("cancelOrderBtn");
    if (cancelOrderBtn) cancelOrderBtn.addEventListener("click", () => openCancel(null));
    page.querySelectorAll("[data-cancel-item]").forEach((b) =>
        b.addEventListener("click", () => openCancel({ itemId: b.dataset.cancelItem, name: b.dataset.itemName, max: Number(b.dataset.max) }))
    );
    document.getElementById("cancelClose").addEventListener("click", closeCancel);
    cancelModal.addEventListener("click", (e) => { if (e.target === cancelModal) closeCancel(); });

    cancelConfirm.addEventListener("click", async () => {
        const body = { reason: cancelReason.value.trim() };
        let url = "/orders/" + orderId + "/cancel";

        if (cancelTarget) {
            const qty = Number(cancelQty.value);
            if (!Number.isInteger(qty) || qty < 1 || qty > cancelTarget.max) {
                cancelError.textContent = "Choose between 1 and " + cancelTarget.max;
                return;
            }
            body.quantity = qty;
            url = "/orders/" + orderId + "/items/" + cancelTarget.itemId + "/cancel";
        }

        cancelConfirm.disabled = true;
        const data = await window.requestJson("PATCH", url, body);
        cancelConfirm.disabled = false;
        if (data.handled) return;

        if (data.success) {
            window.toast(data.message);
            setTimeout(() => window.location.reload(), 700);
        } else {
            cancelError.textContent = data.message || "Could not cancel";
        }
    });

    // ---------- return ----------
    const returnModal = document.getElementById("returnModal");
    const returnReason = document.getElementById("returnReason");
    const returnError = document.getElementById("returnError");
    const returnConfirm = document.getElementById("returnConfirm");
    const returnQtyRow = document.getElementById("returnQtyRow");
    const returnQty = document.getElementById("returnQty");
    let returnTarget = null; // null = everything that can still be returned, otherwise { itemId, max }

    function openReturn(item) {
        returnTarget = item || null;
        document.getElementById("returnTitle").textContent = item ? "Return items" : "Return all items";
        document.getElementById("returnBody").textContent = item
            ? '"' + item.name + '" - choose how many to return and tell us why.'
            : "Every delivered unit that has not been returned yet will be sent back. Tell us why.";
        returnQtyRow.hidden = !item;
        if (item) {
            fillQty(returnQty, item.max);
            document.getElementById("returnQtyHint").textContent = "of " + item.max + " that can be returned";
        }
        returnReason.value = "";
        returnError.textContent = "";
        returnModal.classList.add("open");
    }
    const closeReturn = () => returnModal.classList.remove("open");

    const returnBtn = document.getElementById("returnOrderBtn");
    if (returnBtn) returnBtn.addEventListener("click", () => openReturn(null));
    page.querySelectorAll("[data-return-item]").forEach((b) =>
        b.addEventListener("click", () => openReturn({ itemId: b.dataset.returnItem, name: b.dataset.itemName, max: Number(b.dataset.max) }))
    );
    document.getElementById("returnClose").addEventListener("click", closeReturn);
    returnModal.addEventListener("click", (e) => { if (e.target === returnModal) closeReturn(); });

    returnConfirm.addEventListener("click", async () => {
        const reason = returnReason.value.trim();
        if (reason.length < 5) {
            returnError.textContent = "A reason is required (at least 5 characters)";
            return;
        }

        const body = { reason: reason };
        let url = "/orders/" + orderId + "/return";

        if (returnTarget) {
            const qty = Number(returnQty.value);
            if (!Number.isInteger(qty) || qty < 1 || qty > returnTarget.max) {
                returnError.textContent = "Choose between 1 and " + returnTarget.max;
                return;
            }
            body.quantity = qty;
            url = "/orders/" + orderId + "/items/" + returnTarget.itemId + "/return";
        }

        returnConfirm.disabled = true;
        const data = await window.requestJson("POST", url, body);
        returnConfirm.disabled = false;
        if (data.handled) return;

        if (data.success) {
            window.toast(data.message);
            setTimeout(() => window.location.reload(), 900);
        } else {
            returnError.textContent = data.message || "Could not request the return";
        }
    });
})();
