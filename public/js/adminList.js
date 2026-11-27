/**
 * Generic backend-driven list: search (with clear button), filters and
 * pagination all call the server and swap just the table fragment, so the
 * search box never loses focus. Markup contract:
 *   #listContainer[data-url]   the element whose innerHTML is replaced
 *   #searchInput / #clearSearch (optional)
 *   [data-list-filter]         <select> elements, name = query param
 *   a.page-link[data-page]     pagination links inside the fragment
 */
(function () {
    const container = document.getElementById("listContainer");
    if (!container) return;

    const baseUrl = container.dataset.url;
    const searchInput = document.getElementById("searchInput");
    const clearBtn = document.getElementById("clearSearch");
    const filters = Array.from(document.querySelectorAll("[data-list-filter]"));

    let page = Number(container.dataset.page) || 1;
    let timer = null;
    let requestId = 0;

    function params() {
        const p = new URLSearchParams();
        if (searchInput && searchInput.value.trim()) p.set("search", searchInput.value.trim());
        filters.forEach((f) => { if (f.value && f.value !== "all") p.set(f.name, f.value); });
        if (page > 1) p.set("page", page);
        return p.toString();
    }

    async function load() {
        const myId = ++requestId;
        const qs = params();
        try {
            const res = await fetch(baseUrl + (qs ? "?" + qs : ""), { headers: { "X-Requested-With": "XMLHttpRequest" } });
            if (res.redirected && res.url.indexOf("/admin/login") !== -1) {
                window.location.href = "/admin/login";
                return;
            }
            const html = await res.text();
            if (myId !== requestId) return; // a newer request already won
            container.innerHTML = html;
            history.replaceState(null, "", baseUrl + (qs ? "?" + qs : ""));
            container.dispatchEvent(new CustomEvent("list:loaded"));
        } catch (e) {
            if (window.adminToast) window.adminToast("Could not load data. Please try again.", "error");
        }
    }

    if (searchInput) {
        searchInput.addEventListener("input", () => {
            if (clearBtn) clearBtn.classList.toggle("show", searchInput.value.length > 0);
            clearTimeout(timer);
            timer = setTimeout(() => { page = 1; load(); }, 400);
        });
        searchInput.addEventListener("keydown", (e) => { if (e.key === "Enter") e.preventDefault(); });
    }

    if (clearBtn) {
        clearBtn.addEventListener("click", () => {
            searchInput.value = "";
            clearBtn.classList.remove("show");
            page = 1;
            load();
            searchInput.focus();
        });
    }

    filters.forEach((f) => f.addEventListener("change", () => { page = 1; load(); }));

    container.addEventListener("click", (e) => {
        const link = e.target.closest("a.page-link");
        if (!link) return;
        e.preventDefault();
        if (link.classList.contains("disabled")) return;
        page = Number(link.dataset.page) || 1;
        load();
    });

    window.KiyaraList = {
        reload: function (goToFirstPage) { if (goToFirstPage) page = 1; return load(); },
    };
})();
