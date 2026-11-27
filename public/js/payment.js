/* Shared by the checkout page and the payment-failed page.
   KiyaraPay.post(url, body)  -> JSON request helper
   KiyaraPay.handle(data)     -> does what the server asked: redirect, or open the Razorpay popup */
(function () {
    const post = async (url, body, method) => {
        const res = await fetch(url, {
            method: method || "POST",
            headers: { "Content-Type": "application/json", "X-Requested-With": "XMLHttpRequest" },
            body: body ? JSON.stringify(body) : undefined,
        });
        let data = {};
        try { data = await res.json(); } catch (e) { /* not JSON */ }
        return data;
    };

    const loadRazorpay = () =>
        new Promise((resolve, reject) => {
            if (window.Razorpay) return resolve();
            const s = document.createElement("script");
            s.src = "https://checkout.razorpay.com/v1/checkout.js";
            s.onload = resolve;
            s.onerror = () => reject(new Error("Could not load Razorpay"));
            document.head.appendChild(s);
        });

    const openRazorpay = async (info, onFail) => {
        try { await loadRazorpay(); } catch (e) {
            const out = await post(`/payments/${info.orderId}/abandon`, { reason: "Could not load the payment window" });
            return (window.location.href = out.redirect || `/orders/${info.orderId}/payment-failed`);
        }

        let finished = false;
        const fail = async (reason) => {
            if (finished) return;
            finished = true;
            const out = await post(`/payments/${info.orderId}/abandon`, { reason });
            window.location.href = out.redirect || `/orders/${info.orderId}/payment-failed`;
        };

        const rzp = new window.Razorpay({
            key: info.key,
            amount: info.amount,
            currency: info.currency,
            name: info.name,
            description: info.description,
            order_id: info.razorpayOrderId,
            prefill: info.prefill,
            theme: { color: "#6b6b3d" },
            handler: async (response) => {
                finished = true;
                const out = await post("/payments/razorpay/verify", {
                    orderId: info.orderId,
                    razorpay_order_id: response.razorpay_order_id,
                    razorpay_payment_id: response.razorpay_payment_id,
                    razorpay_signature: response.razorpay_signature,
                });
                window.location.href = out.redirect || `/orders/${info.orderId}`;
            },
            modal: { ondismiss: () => fail("You closed the payment window") },
        });
        rzp.on("payment.failed", (r) => fail((r && r.error && r.error.description) || "The payment failed"));
        rzp.open();
        if (onFail) onFail();
    };

    window.KiyaraPay = {
        post,
        handle: async (data, onStop) => {
            if (data.redirect) return (window.location.href = data.redirect);
            if (data.gateway === "RAZORPAY") return openRazorpay(data.razorpay, onStop);
            if (onStop) onStop();
        },
    };
})();
