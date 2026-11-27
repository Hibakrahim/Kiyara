/* Shared admin helpers: toast, confirm modal, JSON fetch. */
(function () {
    const stack = document.getElementById("toastStack");

    window.adminToast = function (message, type) {
        if (!stack) return;
        const el = document.createElement("div");
        el.className = "toast " + (type === "error" ? "toast-error" : "toast-success");
        el.textContent = message;
        stack.appendChild(el);
        setTimeout(() => el.classList.add("hide"), 3200);
        setTimeout(() => el.remove(), 3700);
    };

    const overlay = document.getElementById("confirmOverlay");
    const titleEl = document.getElementById("confirmTitle");
    const bodyEl = document.getElementById("confirmBody");
    const okBtn = document.getElementById("confirmOk");
    const cancelBtn = document.getElementById("confirmCancel");

    window.confirmAction = function (opts) {
        return new Promise((resolve) => {
            titleEl.textContent = opts.title || "Are you sure?";
            bodyEl.textContent = opts.body || "";
            okBtn.textContent = opts.confirmText || "Confirm";
            okBtn.className = opts.danger === false ? "primary" : "danger";
            overlay.classList.add("open");

            const close = (result) => {
                overlay.classList.remove("open");
                okBtn.onclick = cancelBtn.onclick = overlay.onclick = null;
                resolve(result);
            };
            okBtn.onclick = () => close(true);
            cancelBtn.onclick = () => close(false);
            overlay.onclick = (e) => { if (e.target === overlay) close(false); };
        });
    };

    // POST/GET helper that always talks JSON and handles an expired admin session.
    window.adminFetch = async function (url, options) {
        options = options || {};
        const res = await fetch(url, {
            method: options.method || "POST",
            headers: { "Content-Type": "application/json", "X-Requested-With": "XMLHttpRequest" },
            body: options.body ? JSON.stringify(options.body) : undefined,
        });
        if (res.redirected && res.url.indexOf("/admin/login") !== -1) {
            window.location.href = "/admin/login";
            return { success: false, message: "Session expired" };
        }
        try {
            return await res.json();
        } catch (e) {
            return { success: false, message: "Unexpected server response" };
        }
    };
})();
