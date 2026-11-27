/* Address form: pin code accepts digits only and is checked as the customer types.
   The server repeats every check (and also verifies the pin code against the state). */
(function () {
    const form = document.getElementById("addressForm");
    const pin = document.getElementById("pinCode");
    const pinError = document.getElementById("pinCodeError");
    if (!form || !pin) return;

    function check(value) {
        const v = value.trim();
        if (!v) return "Pin code is required";
        if (!/^[0-9]{6}$/.test(v)) return "Pin code must be exactly 6 digits";
        if (v[0] === "0") return "Pin code cannot start with 0";
        if (/^(\d)\1{5}$/.test(v) || v === "123456" || v === "654321") return "Please enter a real pin code";
        return "";
    }

    function show(message) {
        pinError.textContent = message;
        pin.closest(".field").classList.toggle("error", Boolean(message));
    }

    // digits only, never more than 6
    pin.addEventListener("input", () => {
        const cleaned = pin.value.replace(/\D/g, "").slice(0, 6);
        if (cleaned !== pin.value) pin.value = cleaned;
        if (pinError.textContent) show(check(pin.value));
    });
    pin.addEventListener("blur", () => show(check(pin.value)));

    form.addEventListener("submit", (e) => {
        const message = check(pin.value);
        if (message) {
            e.preventDefault();
            show(message);
            pin.focus();
        }
    });
})();
