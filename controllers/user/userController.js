const { validateSignup, validateResetPassword } = require("../../helpers/validation");
const {
    signupUser,
    verifySignupOtp,
    resendSignupOtp,
    loginUser,
    forgotPassword,
    verifyResetOtp,
    resetPassword,
} = require("../../services/user/userService");

const User = require("../../models/user/userModel");
const { redirectWithFlash, takeFlash } = require("../../utils/flash");
const { markOtpSent, getResendSecondsLeft } = require("../../utils/otpTimer");

const loadHome = (req, res) => {
    res.render("user/home", { title: "KIYARA | Timeless Brilliance", active: "home" });
};

const loadSignup = async (req, res) => {
    const flash = takeFlash(req);

    // Came through an invite link: show who invited them (the token itself is never put in the page).
    let invitedBy = "";
    if (req.session.referralToken) {
        const referrer = await User.findOne({ referralToken: req.session.referralToken }).select("firstName").lean();
        if (referrer) invitedBy = referrer.firstName;
    }

    res.render("user/signup", {
        title: "Create an account",
        errors: flash.errors || {},
        formData: flash.formData || {},
        invitedBy,
    });
};

// GET /r/:token - an invite link. Remember the token, then continue to the normal signup page.
const referralLink = (req, res) => {
    const token = String(req.params.token || "");
    if (/^[a-f0-9]{24}$/.test(token)) req.session.referralToken = token;
    req.session.save(() => res.redirect("/signup"));
};

const loadLogin = (req, res) => {
    const flash = takeFlash(req);
    res.render("user/login", {
        title: "Login",
        errors: flash.errors || {},
        formData: flash.formData || {},
    });
};

const loadOtp = (req, res) => {
    const flow = req.session.otpFlow;

    const email =
        flow === "SIGNUP" ? req.session.signupData?.email :
        flow === "RESET_PASSWORD" ? req.session.resetPasswordEmail :
        null;

    if (!email) {
        return res.redirect("/signup");
    }

    const flash = takeFlash(req);

    res.render("user/otp", {
        title: "OTP Verification",
        email,
        error: flash.error || null,
        // Seconds left on the resend timer - survives wrong-code attempts and reloads
        resendSeconds: getResendSecondsLeft(req.session),
    });
};

const loadForgotPassword = (req, res) => {
    const flash = takeFlash(req);
    res.render("user/forgot-password", {
        title: "Forgot Password",
        errors: flash.errors || {},
        formData: flash.formData || {},
    });
};

const loadResetPassword = (req, res) => {
    res.render("user/reset-password", {
        title: "Reset Password",
        errors: takeFlash(req).errors || {},
    });
};

const signup = async (req, res) => {
    try {
        const { firstName, lastName, email, phone, password, confirmPassword, referralCode, terms } = req.body;
        const formData = { firstName, lastName, email, phone, referralCode };

        const errors = validateSignup(req.body);
        if (errors) {
            return redirectWithFlash(req, res, "/signup", { errors, formData });
        }

        const result = await signupUser({ firstName, lastName, email, phone, password, referralCode, referralToken: req.session.referralToken });

        if (!result.success) {
            return redirectWithFlash(req, res, "/signup", {
                errors: result.errors || { general: result.message },
                formData,
            });
        }

        req.session.signupData = result.signupData;
        req.session.otpFlow = "SIGNUP";
        delete req.session.resetPasswordEmail;
        delete req.session.resetPasswordVerified;
        markOtpSent(req.session);

        return req.session.save(() => res.redirect("/otp"));
    } catch (error) {
        console.error("Signup Controller Error:", error);
        return redirectWithFlash(req, res, "/signup", {
            errors: { general: "Something went wrong. Please try again." },
            formData: {
                firstName: req.body ? req.body.firstName : "",
                lastName: req.body ? req.body.lastName : "",
                email: req.body ? req.body.email : "",
                phone: req.body ? req.body.phone : "",
            },
        });
    }
};

const verifyOtp = async (req, res) => {
    try {
        const { otp } = req.body;
        const flow = req.session.otpFlow;

        if (flow === "RESET_PASSWORD") {
            const email = req.session.resetPasswordEmail;

            if (!email) {
                return res.redirect("/forgot-password");
            }

            const result = await verifyResetOtp({ email, enteredOtp: otp });

            if (!result.success) {
                return redirectWithFlash(req, res, "/otp", { error: result.message });
            }

            req.session.resetPasswordVerified = true;
            delete req.session.otpFlow;

            return res.redirect("/reset-password");
        }

        if (flow === "SIGNUP") {
            const signupData = req.session.signupData;

            if (!signupData) {
                return res.redirect("/signup");
            }

            const result = await verifySignupOtp({
                email: signupData.email,
                enteredOtp: otp ? otp.trim() : "",
                signupData,
            });

            if (!result.success) {
                return redirectWithFlash(req, res, "/otp", { error: result.message });
            }

            req.session.userId = result.user._id;
            delete req.session.signupData;
            delete req.session.otpFlow;

            return req.session.save(() => res.redirect("/"));
        }

        return res.redirect("/signup");
    } catch (error) {
        console.error("OTP Verification Error:", error);
        return res.status(500).send("Something went wrong");
    }
};

const login = async (req, res) => {
    try {
        const { email, password } = req.body;

        if (!email || !password) {
            return redirectWithFlash(req, res, "/login", {
                errors: { general: "Email and password are required" },
                formData: { email },
            });
        }

        const result = await loginUser({ email, password });

        if (!result.success) {
            return redirectWithFlash(req, res, "/login", {
                errors: { general: result.message },
                formData: { email },
            });
        }

        req.session.userId = result.user._id;

        return req.session.save(() => {
            res.redirect("/");
        });
    } catch (error) {
        console.error("Login Controller Error:", error);
        return redirectWithFlash(req, res, "/login", {
            errors: { general: "Something went wrong. Please try again." },
            formData: { email: req.body.email },
        });
    }
};

const forgotPasswordController = async (req, res) => {
    try {
        const { email } = req.body;

        if (!email || !email.trim()) {
            return redirectWithFlash(req, res, "/forgot-password", {
                errors: { email: "Email address is required" },
                formData: { email },
            });
        }

        const result = await forgotPassword({ email: email.trim() });

        if (!result.success) {
            return redirectWithFlash(req, res, "/forgot-password", {
                errors: { general: result.message },
                formData: { email },
            });
        }

        req.session.resetPasswordEmail = result.email;
        req.session.otpFlow = "RESET_PASSWORD";
        delete req.session.signupData;
        markOtpSent(req.session);

        return req.session.save(() => res.redirect("/otp"));
    } catch (error) {
        console.error("Forgot Password Error:", error);
        return res.status(500).send("Something went wrong");
    }
};

const resetPasswordController = async (req, res) => {
    try {
        const email = req.session.resetPasswordEmail;
        const verified = req.session.resetPasswordVerified;
        const { password, confirmPassword } = req.body;

        if (!email || !verified) {
            return res.redirect("/forgot-password");
        }

        const errors = validateResetPassword({ password, confirmPassword });
        if (errors) {
            return redirectWithFlash(req, res, "/reset-password", { errors });
        }

        const result = await resetPassword({ email, password });

        if (!result.success) {
            return redirectWithFlash(req, res, "/reset-password", { errors: { general: result.message } });
        }

        delete req.session.resetPasswordEmail;
        delete req.session.resetPasswordVerified;

        return res.redirect("/login");
    } catch (error) {
        console.error("Reset Password Error:", error);
        return res.status(500).send("Something went wrong");
    }
};

const resendOtp = async (req, res) => {
    try {
        const flow = req.session.otpFlow;

        if (flow === "RESET_PASSWORD") {
            const email = req.session.resetPasswordEmail;

            if (!email) {
                return res.status(400).json({ success: false, message: "Password reset session expired. Please start again." });
            }

            const result = await forgotPassword({ email });

            if (!result.success) {
                return res.status(400).json({ success: false, message: result.message });
            }

            markOtpSent(req.session);
            return res.status(200).json({ success: true, message: "A new verification code has been sent to your email." });
        }

        if (flow === "SIGNUP") {
            const signupData = req.session.signupData;

            if (!signupData) {
                return res.status(400).json({ success: false, message: "Signup session expired. Please sign up again." });
            }

            const result = await resendSignupOtp({ email: signupData.email });

            if (!result.success) {
                return res.status(400).json({ success: false, message: result.message });
            }

            markOtpSent(req.session);
            return res.status(200).json({ success: true, message: "A new verification code has been sent to your email." });
        }

        return res.sttus(400).json({ success: false, message: "Session expired. Please start again." });
    } catch (error) {
        console.error("Resend OTP Error:", error);
        return res.status(500).json({ success: false, message: "Failed to resend code. Please try again." });
    }
};

const logout = (req, res) => {
    req.session.destroy(() => res.redirect("/login"));
};

module.exports = {
    loadHome,
    loadSignup,
    referralLink,
    loadLogin,
    loadOtp,
    loadForgotPassword,
    loadResetPassword,
    forgotPasswordController,
    resetPasswordController,
    signup,
    login,
    verifyOtp,
    resendOtp,
    logout,
};
