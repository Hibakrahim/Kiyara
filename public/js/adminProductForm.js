/**
 * Product form: multiple images, each one cropped (1:1) and resized to
 * 800x800 in the browser BEFORE it is uploaded. The cropped blobs are sent
 * with fetch/FormData; the server validates the minimum image count again.
 */
(function () {
    const form = document.getElementById("productForm");
    if (!form) return;

    const MIN = Number(form.dataset.min);
    const MAX = Number(form.dataset.max);
    const OUTPUT_SIZE = 800;
    const MAX_ORIGINAL_BYTES = 15 * 1024 * 1024;
    const ALLOWED = ["image/jpeg", "image/png", "image/webp"];

    let existing = JSON.parse(form.dataset.existing || "[]"); // URLs already saved
    let removed = [];                                           // existing URLs the admin removed
    let added = [];                                             // { blob, url } cropped, not yet uploaded

    const grid = document.getElementById("imageGrid");
    const counter = document.getElementById("imageCounter");
    const input = document.getElementById("imageInput");
    const addBtn = document.getElementById("addImageBtn");
    const imagesError = document.getElementById("err-images");

    const overlay = document.getElementById("cropOverlay");
    const cropImg = document.getElementById("cropImage");
    const cropProgress = document.getElementById("cropProgress");
    let cropper = null;
    let queue = [];
    let queueTotal = 0;

    const total = () => existing.length + added.length;

    function render() {
        grid.innerHTML = "";
        const tiles = existing.map((url) => ({ url, kind: "existing" })).concat(added.map((a, i) => ({ url: a.url, kind: "new", index: i })));

        tiles.forEach((t, position) => {
            const tile = document.createElement("div");
            tile.className = "image-tile";
            tile.innerHTML = '<img alt="">' + (position === 0 ? '<span class="main-tag">Main</span>' : "") +
                '<button type="button" class="remove-img" aria-label="Remove image">&times;</button>';
            tile.querySelector("img").src = t.url;
            tile.querySelector(".remove-img").addEventListener("click", () => {
                if (t.kind === "existing") {
                    existing = existing.filter((u) => u !== t.url);
                    removed.push(t.url);
                } else {
                    URL.revokeObjectURL(added[t.index].url);
                    added.splice(t.index, 1);
                }
                imagesError.textContent = "";
                render();
            });
            grid.appendChild(tile);
        });

        counter.textContent = total() + " of " + MAX + " images" + (total() < MIN ? " (at least " + MIN + " required)" : "");
        counter.style.color = total() < MIN ? "var(--error)" : "var(--muted)";
        // Limit reached: the button is disabled (and says why) until an image is removed
        const full = total() >= MAX;
        addBtn.disabled = full;
        addBtn.title = full ? "Maximum of " + MAX + " images reached - remove one to add another" : "";
        addBtn.textContent = full ? "Maximum images reached" : "+ Add image";
    }

    // ---------- choose files -> crop queue ----------
    addBtn.addEventListener("click", () => {
        if (total() >= MAX) return;
        input.click();
    });

    input.addEventListener("change", () => {
        imagesError.textContent = "";
        const files = Array.from(input.files);
        input.value = "";

        const room = MAX - total();
        const valid = [];
        files.forEach((f) => {
            if (ALLOWED.indexOf(f.type) === -1) { imagesError.textContent = "Only JPG, PNG or WEBP images are allowed"; return; }
            if (f.size > MAX_ORIGINAL_BYTES) { imagesError.textContent = "Each image must be smaller than 15MB"; return; }
            valid.push(f);
        });
        if (valid.length > room) {
            imagesError.textContent = "You can add " + room + " more image" + (room === 1 ? "" : "s") + " (maximum " + MAX + ")";
            valid.length = Math.max(room, 0);
        }
        if (!valid.length) return;

        if (typeof Cropper === "undefined") {
            imagesError.textContent = "The image cropper could not be loaded. Check your internet connection and reload the page.";
            return;
        }

        queue = valid;
        queueTotal = valid.length;
        nextInQueue();
    });

    function nextInQueue() {
        if (!queue.length) { closeCropper(); render(); return; }
        const file = queue.shift();
        cropProgress.textContent = "Image " + (queueTotal - queue.length) + " of " + queueTotal;

        const reader = new FileReader();
        reader.onload = (e) => {
            if (cropper) { cropper.destroy(); cropper = null; }
            cropImg.src = e.target.result;
            overlay.classList.add("open");
            cropper = new Cropper(cropImg, {
                aspectRatio: 1,
                viewMode: 1,
                dragMode: "move",
                autoCropArea: 1,
                background: false,
                responsive: true,
            });
        };
        reader.readAsDataURL(file);
    }

    function closeCropper() {
        overlay.classList.remove("open");
        if (cropper) { cropper.destroy(); cropper = null; }
        cropImg.removeAttribute("src");
    }

    document.getElementById("zoomIn").addEventListener("click", () => cropper && cropper.zoom(0.1));
    document.getElementById("zoomOut").addEventListener("click", () => cropper && cropper.zoom(-0.1));
    document.getElementById("rotateLeft").addEventListener("click", () => cropper && cropper.rotate(-90));
    document.getElementById("cropReset").addEventListener("click", () => cropper && cropper.reset());

    document.getElementById("cropCancel").addEventListener("click", nextInQueue);

    document.getElementById("cropConfirm").addEventListener("click", () => {
        if (!cropper) return;
        const canvas = cropper.getCroppedCanvas({
            width: OUTPUT_SIZE,
            height: OUTPUT_SIZE,
            imageSmoothingQuality: "high",
            fillColor: "#ffffff",
        });
        if (!canvas) { adminToast("Could not crop this image", "error"); return; }

        canvas.toBlob((blob) => {
            if (!blob) { adminToast("Could not crop this image", "error"); return; }
            added.push({ blob: blob, url: URL.createObjectURL(blob) });
            nextInQueue();
        }, "image/jpeg", 0.9);
    });

    // ---------- submit ----------
    function clearErrors() {
        form.querySelectorAll(".error-msg").forEach((el) => (el.textContent = ""));
    }
    function showErrors(errors) {
        Object.keys(errors).forEach((key) => {
            const el = document.getElementById("err-" + key);
            if (el) el.textContent = errors[key];
        });
        const first = form.querySelector(".error-msg:not(:empty)");
        if (first) first.scrollIntoView({ behavior: "smooth", block: "center" });
    }

    form.addEventListener("submit", async (e) => {
        e.preventDefault();
        clearErrors();

        // Quick client-side checks (the server re-validates everything)
        const errors = {};
        const val = (n) => form.elements[n].value.trim();
        if (val("name").length < 3) errors.name = "Product name must be at least 3 characters";
        if (!val("category")) errors.category = "Select a category";
        if (!(Number(val("price")) > 0)) errors.price = "Enter a valid price greater than 0";
        const d = val("discountPercent");
        if (d !== "" && (Number(d) < 0 || Number(d) > 90)) errors.discountPercent = "Discount must be between 0 and 90";
        if (val("stock") === "" || !Number.isInteger(Number(val("stock"))) || Number(val("stock")) < 0) errors.stock = "Stock must be a whole number (0 or more)";
        if (val("description").length < 10) errors.description = "Description must be at least 10 characters";
        if (total() < MIN) errors.images = "Please add at least " + MIN + " images";
        if (Object.keys(errors).length) { showErrors(errors); return; }

        const fd = new FormData(form);
        fd.set("removeImages", JSON.stringify(removed));
        added.forEach((a, i) => fd.append("images", a.blob, "product-" + (i + 1) + ".jpg"));

        const saveBtn = document.getElementById("saveProduct");
        saveBtn.disabled = true;
        const originalLabel = saveBtn.textContent;
        saveBtn.textContent = "Saving...";

        try {
            const res = await fetch(form.dataset.action, {
                method: form.dataset.method || "POST",
                body: fd,
                headers: { "X-Requested-With": "XMLHttpRequest" },
            });
            if (res.redirected && res.url.indexOf("/admin/login") !== -1) {
                window.location.href = "/admin/login";
                return;
            }
            const data = await res.json();

            if (data.success) {
                adminToast(data.message);
                setTimeout(() => (window.location.href = data.redirect || "/admin/products"), 700);
                return;
            }
            if (data.errors) showErrors(data.errors);
            else adminToast(data.message || "Something went wrong", "error");
        } catch (err) {
            adminToast("Could not save the product. Please try again.", "error");
        }
        saveBtn.disabled = false;
        saveBtn.textContent = originalLabel;
    });

    render();
})();
