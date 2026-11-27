const offers = require("../../services/admin/offerService");

const TABS = ["product", "category", "referral"];

const loadOffers = async (req, res) => {
    try {
        const tab = TABS.includes(req.query.tab) ? req.query.tab : "product";
        const view = { title: "Offer Management", tab, referral: null, list: null, targets: null };

        if (tab === "referral") view.referral = await offers.getReferralOffer();
        else {
            view.list = await offers.getOffers(tab.toUpperCase(), { page: req.query.page });
            view.targets = await offers.getOfferTargets();
        }
        res.render("admin/offers", view);
    } catch (error) {
        console.error("Load Offers Error:", error);
        res.status(500).send("Something went wrong");
    }
};

const send = (res, result) => res.status(result.success ? 200 : 400).json(result);

const createProductOfferController = async (req, res) => {
    try {
        send(res, await offers.createOffer("PRODUCT", req.body));
    } catch (error) {
        console.error("Create Product Offer Error:", error);
        res.status(500).json({ success: false, message: "Something went wrong" });
    }
};

const createCategoryOfferController = async (req, res) => {
    try {
        send(res, await offers.createOffer("CATEGORY", req.body));
    } catch (error) {
        console.error("Create Category Offer Error:", error);
        res.status(500).json({ success: false, message: "Something went wrong" });
    }
};

const toggleOfferController = async (req, res) => {
    try {
        send(res, await offers.toggleOffer(req.params.offerId));
    } catch (error) {
        console.error("Toggle Offer Error:", error);
        res.status(500).json({ success: false, message: "Something went wrong" });
    }
};

const deleteOfferController = async (req, res) => {
    try {
        send(res, await offers.deleteOffer(req.params.offerId));
    } catch (error) {
        console.error("Delete Offer Error:", error);
        res.status(500).json({ success: false, message: "Something went wrong" });
    }
};

const saveReferralController = async (req, res) => {
    try {
        send(res, await offers.saveReferralOffer(req.body));
    } catch (error) {
        console.error("Save Referral Offer Error:", error);
        res.status(500).json({ success: false, message: "Something went wrong" });
    }
};

module.exports = {
    loadOffers,
    createProductOfferController,
    createCategoryOfferController,
    toggleOfferController,
    deleteOfferController,
    saveReferralController,
};
