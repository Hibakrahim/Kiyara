const crypto = require("crypto");
const User = require("../../models/user/userModel");
const { getWalletSummary } = require("../../services/user/walletService");
const { getActiveReferralOffer } = require("../../services/admin/offerService");
const { getOrigin } = require("../../utils/origin");

// GET /wallet - balance, history and the referral code / invite link
const loadWallet = async (req, res) => {
    try {
        const summary = await getWalletSummary(req.session.userId, { page: req.query.page });

        // The invite-link token is created the first time it is needed.
        let me = await User.findById(req.session.userId).select("referralId referralToken").lean();
        if (!me.referralToken) {
            const referralToken = crypto.randomBytes(12).toString("hex");
            await User.updateOne({ _id: req.session.userId, referralToken: { $exists: false } }, { $set: { referralToken } });
            me = await User.findById(req.session.userId).select("referralId referralToken").lean();
        }

        res.render("user/wallet", {
            title: "My Wallet | KIYARA",
            active: "wallet",
            ...summary,
            referralCode: me.referralId || "",
            inviteLink: `${getOrigin(req)}/r/${me.referralToken}`,
            referralOffer: await getActiveReferralOffer(),
        });
    } catch (error) {
        console.error("Wallet Error:", error);
        res.status(500).send("Something went wrong");
    }
};

module.exports = { loadWallet };
