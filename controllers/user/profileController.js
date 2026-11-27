const {
    getProfile,
    updateProfile,
    changePassword,
    requestEmailChange,
    confirmEmailChange,
    resendChangeEmailOtp,
    deleteAccount,
} = require("../../services/user/profileService");

const { getAddresses } = require("../../services/user/addressService");
const { redirectWithFlash, takeFlash } = require("../../utils/flash");
const { markOtpSent, getResendSecondsLeft } = require("../../utils/otpTimer");
const { validateProfileEdit, validatePasswordChange } = require("../../helpers/validation");
const { deleteImages } = require("../../utils/cloudinary");

const loadProfile = async (req, res) => {
    try {
        const result = await getProfile(req.session.userId);
        if (!result.success) {
            return res.redirect("/login");
        }

        const addressResult = await getAddresses(req.session.userId);
        const addresses = addressResult.addresses || [];
        const defaultAddress = addresses.find((a) => a.isDefault) || addresses[0] || null;

        const joinedDate = result.user.createdAt
            ? new Date(result.user.createdAt).toLocaleDateString("en-US", { month: "long", year: "numeric" })
            : "";

        res.render("user/profile", {
            title: "Profile",
            user: result.user,
            defaultAddress,
            joinedDate,
            success: req.query.success || null,
        });
    } catch (error) {
        console.error("Load Profile Error:", error);
        res.status(500).send("Something went wrong");
    }
};

const loadEditProfile = async (req, res) => {
    try {
        const result = await getProfile(req.session.userId);
        if (!result.success) {
            return res.redirect("/login");
        }

        res.render("user/profile-edit", {
            title: "Edit Profile",
            user: result.user,
            errors: req.query.uploadError ? { general: req.query.uploadError } : takeFlash(req).errors || {},
        });
    } catch (error) {
        console.error("Load Edit Profile Error:", error);
        res.status(500).send("Something went wrong");
    }
};

const updateProfileController = async (req, res) => {
    // Already uploaded to Cloudinary by the avatarUpload middleware (null when no new photo was chosen).
    const newAvatar = req.uploadedAvatar || null;

    try {
        const { firstName, lastName, phone, dob } = req.body;

        const errors = validateProfileEdit({ firstName, lastName, phone });
        if (errors) {
            await deleteImages([newAvatar]); // don't leave an orphaned upload behind
            return redirectWithFlash(req, res, "/profile/edit", { errors });
        }

        const before = newAvatar ? await getProfile(req.session.userId) : null;

        const result = await updateProfile(req.session.userId, { firstName, lastName, phone, dob, avatar: newAvatar });

        if (!result.success) {
            await deleteImages([newAvatar]);
            return redirectWithFlash(req, res, "/profile/edit", { errors: { general: result.message } });
        }

        // The old photo is only removed once the new one is saved. Google profile photos are never touched.
        if (newAvatar && before && before.success && before.user.avatar && before.user.avatar !== newAvatar) {
            await deleteImages([before.user.avatar]);
        }

        return res.redirect("/profile?success=Profile updated successfully");
    } catch (error) {
        await deleteImages([newAvatar]);
        console.error("Update Profile Error:", error);
        res.status(500).send("Something went wrong");
    }
};

const loadAccountSettings = async (req, res) => {
    const result = await getProfile(req.session.userId);
    if (!result.success) {
        return res.redirect("/login");
    }
    res.render("user/account-settings", {
        title: "Account Settings",
        user: result.user,
        success: req.query.success || null,
    });
};

const loadChangePassword = async (req, res) => {
    const result = await getProfile(req.session.userId);
    if (!result.success) {
        return res.redirect("/login");
    }
    if (result.user.authProvider === "GOOGLE") {
        return res.redirect("/profile/account-settings");
    }
    res.render("user/change-password", { title: "Change Password", errors: takeFlash(req).errors || {}, user: result.user });
};

const changePasswordController = async (req, res) => {
    try {
        const { currentPassword, newPassword, confirmNewPassword } = req.body;

        const errors = validatePasswordChange({ currentPassword, newPassword, confirmNewPassword });
        if (errors) {
            return redirectWithFlash(req, res, "/profile/change-password", { errors });
        }

        const result = await changePassword(req.session.userId, { currentPassword, newPassword });

        if (!result.success) {
            return redirectWithFlash(req, res, "/profile/change-password", { errors: { general: result.message } });
        }

        return res.redirect("/profile/account-settings?success=Password changed successfully");
    } catch (error) {
        console.error("Change Password Error:", error);
        res.status(500).send("Something went wrong");
    }
};

const loadChangeEmail = async (req, res) => {
    const result = await getProfile(req.session.userId);
    if (!result.success) {
        return res.redirect("/login");
    }
    if (result.user.authProvider === "GOOGLE") {
        return res.redirect("/profile/account-settings");
    }
    res.render("user/change-email", {
        title: "Change Email",
        errors: takeFlash(req).errors || {},
        step: "request",
        user: result.user,
    });
};

// Step 2 page: enter the OTP that was sent to the new email
const loadVerifyEmailChange = async (req, res) => {
    const result = await getProfile(req.session.userId);
    if (!result.success) {
        return res.redirect("/login");
    }

    const newEmail = req.session.pendingEmail;
    if (!newEmail) {
        return res.redirect("/profile/change-email");
    }

    res.render("user/change-email", {
        title: "Change Email",
        errors: takeFlash(req).errors || {},
        step: "verify",
        newEmail,
        user: result.user,
        resendSeconds: getResendSecondsLeft(req.session, "changeEmailOtpSentAt"),
    });
};

const requestEmailChangeController = async (req, res) => {
    try {
        const { newEmail, password } = req.body;
        const back = "/profile/change-email";

        const errors = {};
        if (!newEmail || !newEmail.trim()) errors.newEmail = "Email is required";
        if (!password) errors.password = "Enter your current password to continue";
        if (Object.keys(errors).length) {
            return redirectWithFlash(req, res, back, { errors });
        }

        // The password is verified inside the service BEFORE any OTP is generated or sent
        const result = await requestEmailChange(req.session.userId, newEmail, password);

        if (!result.success) {
            return redirectWithFlash(req, res, back, {
                errors: result.field ? { [result.field]: result.message } : { general: result.message },
            });
        }

        req.session.pendingEmail = result.email;
        markOtpSent(req.session, "changeEmailOtpSentAt");

        return req.session.save(() => res.redirect("/profile/change-email/verify"));
    } catch (error) {
        console.error("Request Email Change Error:", error);
        res.status(500).send("Something went wrong");
    }
};

const confirmEmailChangeController = async (req, res) => {
    try {
        const { otp } = req.body;
        const newEmail = req.session.pendingEmail;
        const back = "/profile/change-email/verify";

        if (!newEmail) {
            return res.redirect("/profile/change-email");
        }

        if (!otp || !/^\d{4}$/.test(otp.trim())) {
            return redirectWithFlash(req, res, back, { errors: { otp: "Enter the 4-digit code sent to your new email" } });
        }

        const result = await confirmEmailChange(req.session.userId, newEmail, otp);

        if (!result.success) {
            return redirectWithFlash(req, res, back, { errors: { general: result.message } });
        }

        delete req.session.pendingEmail;
        delete req.session.changeEmailOtpSentAt;

        return res.redirect("/profile/account-settings?success=Email updated successfully");
    } catch (error) {
        console.error("Confirm Email Change Error:", error);
        res.status(500).send("Something went wrong");
    }
};

const resendChangeEmailOtpController = async (req, res) => {
    try {
        const newEmail = req.session.pendingEmail;
        if (!newEmail) {
            return res.status(400).json({ success: false, message: "Session expired. Please start again." });
        }
        await resendChangeEmailOtp(newEmail);
        markOtpSent(req.session, "changeEmailOtpSentAt");
        return res.status(200).json({ success: true, message: "A new verification code has been sent." });
    } catch (error) {
        console.error("Resend Change Email OTP Error:", error);
        return res.status(500).json({ success: false, message: "Failed to resend code." });
    }
};

const deleteAccountController = async (req, res) => {
    try {
        await deleteAccount(req.session.userId);
        req.session.destroy(() => res.redirect("/login"));
    } catch (error) {
        console.error("Delete Account Error:", error);
        res.status(500).send("Something went wrong");
    }
};

module.exports = {
    loadProfile,
    loadEditProfile,
    updateProfileController,
    loadAccountSettings,
    loadChangePassword,
    changePasswordController,
    loadChangeEmail,
    loadVerifyEmailChange,
    requestEmailChangeController,
    confirmEmailChangeController,
    resendChangeEmailOtpController,
    deleteAccountController,
};
