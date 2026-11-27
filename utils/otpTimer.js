/**
 * The resend countdown is tracked on the server (in the session) from the
 * moment an OTP is actually sent, so reloading the page or entering a wrong
 * code never restarts it.
 */
const OTP_RESEND_SECONDS = 60;

const markOtpSent = (session, key = "otpSentAt") => {
    session[key] = Date.now();
};

const getResendSecondsLeft = (session, key = "otpSentAt") => {
    const sentAt = session[key];
    if (!sentAt) return 0;
    const left = OTP_RESEND_SECONDS - Math.floor((Date.now() - sentAt) / 1000);
    return Math.min(OTP_RESEND_SECONDS, Math.max(0, left));
};

module.exports = { OTP_RESEND_SECONDS, markOtpSent, getResendSecondsLeft };
