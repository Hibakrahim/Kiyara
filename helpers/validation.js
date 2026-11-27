const NAME_REGEX = /^[a-zA-Z\s]+$/;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_REGEX = /^[0-9]{10}$/;
const { validatePinCode } = require("./pinCode");

const validateName = (value, label) => {
    if (!value || !value.trim()) return `${label} is required`;
    if (value.trim().length < 2) return `${label} must be at least 2 characters`;
    if (!NAME_REGEX.test(value.trim())) return `${label} can only contain letters and spaces`;
    return null;
};

const validatePhone = (phone, { required = true } = {}) => {
    if (!phone || !phone.trim()) {
        return required ? "Phone number is required" : null;
    }
    if (!PHONE_REGEX.test(phone.trim())) return "Please enter a valid 10-digit phone number";
    return null;
};

const validatePassword = (password) => {
    if (!password) return "Password is required";
    if (password.length < 8) return "Password must be at least 8 characters";
    if (!/(?=.*[A-Za-z])(?=.*\d)(?=.*[!@#$%^&*(),.?":{}|<>_\-])/.test(password)) {
        return "Password must contain letters, numbers, and a special character";
    }
    return null;
};

/**
 * Validates signup form data.
 * Returns an object with field-level error messages or null if all fields are valid.
 */
const validateSignup = (data) => {
    const errors = {};
    const { firstName, lastName, email, phone, password, confirmPassword, terms } = data;

    const firstNameError = validateName(firstName, "First name");
    if (firstNameError) errors.firstName = firstNameError;

    const lastNameError = validateName(lastName, "Last name");
    if (lastNameError) errors.lastName = lastNameError;

    if (!email || !email.trim()) {
        errors.email = "Email address is required";
    } else if (!EMAIL_REGEX.test(email.trim())) {
        errors.email = "Please enter a valid email address";
    }

    const phoneError = validatePhone(phone);
    if (phoneError) errors.phone = phoneError;

    const passwordError = validatePassword(password);
    if (passwordError) errors.password = passwordError;

    if (!confirmPassword) {
        errors.confirmPassword = "Please confirm your password";
    } else if (password !== confirmPassword) {
        errors.confirmPassword = "Passwords do not match";
    }

    if (terms !== "on" && terms !== true) {
        errors.terms = "You must agree to the Terms of use and Privacy Policy";
    }

    return Object.keys(errors).length > 0 ? errors : null;
};

const validateProfileEdit = ({ firstName, lastName, phone }) => {
    const errors = {};

    const firstNameError = validateName(firstName, "First name");
    if (firstNameError) errors.firstName = firstNameError;

    const lastNameError = validateName(lastName, "Last name");
    if (lastNameError) errors.lastName = lastNameError;

    const phoneError = validatePhone(phone, { required: false });
    if (phoneError) errors.phone = phoneError;

    return Object.keys(errors).length > 0 ? errors : null;
};

const validatePasswordChange = ({ currentPassword, newPassword, confirmNewPassword }) => {
    const errors = {};

    if (!currentPassword) errors.currentPassword = "Current password is required";

    const newPasswordError = validatePassword(newPassword);
    if (newPasswordError) errors.newPassword = newPasswordError;

    if (!confirmNewPassword) {
        errors.confirmNewPassword = "Please confirm your new password";
    } else if (newPassword !== confirmNewPassword) {
        errors.confirmNewPassword = "Passwords do not match";
    }

    return Object.keys(errors).length > 0 ? errors : null;
};

const validateResetPassword = ({ password, confirmPassword }) => {
    const errors = {};

    const passwordError = validatePassword(password);
    if (passwordError) errors.password = passwordError;

    if (!confirmPassword) {
        errors.confirmPassword = "Please confirm your password";
    } else if (password !== confirmPassword) {
        errors.confirmPassword = "Passwords do not match";
    }

    return Object.keys(errors).length > 0 ? errors : null;
};

const validateAddress = (body) => {
    const errors = {};
    const { firstName, lastName, addressLine1, phone, pinCode, city, state, country } = body;

    if (!firstName || !firstName.trim()) errors.firstName = "First name is required";
    if (!lastName || !lastName.trim()) errors.lastName = "Last name is required";
    if (!addressLine1 || !addressLine1.trim()) errors.addressLine1 = "Address line 1 is required";
    if (!phone || !PHONE_REGEX.test(phone.replace(/\D/g, "").slice(-10))) errors.phone = "Enter a valid 10-digit phone number";
    const pinError = validatePinCode(pinCode, { state, country });
    if (pinError) errors.pinCode = pinError;
    if (!city || !city.trim()) errors.city = "City is required";
    if (!state || !state.trim()) errors.state = "State is required";
    if (!country || !country.trim()) errors.country = "Country is required";

    return Object.keys(errors).length > 0 ? errors : null;
};

module.exports = {
    validateSignup,
    validateName,
    validatePhone,
    validatePassword,
    validateProfileEdit,
    validatePasswordChange,
    validateResetPassword,
    validateAddress,
};
