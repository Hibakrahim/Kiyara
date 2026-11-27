const {
    getAddresses,
    getAddressById,
    addAddress,
    updateAddress,
    deleteAddress,
    setDefaultAddress,
} = require("../../services/user/addressService");
const { getProfile } = require("../../services/user/profileService");
const { validateAddress } = require("../../helpers/validation");
const { validatePinCode } = require("../../helpers/pinCode");
const { redirectWithFlash, takeFlash } = require("../../utils/flash");

// After saving an address from the checkout page the customer goes straight back to checkout.
const nextUrl = (req) => (req.query.returnTo === "checkout" ? "/checkout" : "/addresses");
const returnToQuery = (req) => (req.query.returnTo === "checkout" ? "?returnTo=checkout" : "");

const loadAddresses = async (req, res) => {
    try {
        const [result, profileResult] = await Promise.all([
            getAddresses(req.session.userId),
            getProfile(req.session.userId),
        ]);
        const addresses = result.addresses || [];
        // Addresses saved before the stricter pin code rules may need a correction.
        const pinIssues = {};
        addresses.forEach((a) => {
            const issue = validatePinCode(a.pinCode, { state: a.state, country: a.country });
            if (issue) pinIssues[String(a._id)] = issue;
        });

        res.render("user/address-dashboard", {
            title: "Addresses",
            addresses,
            pinIssues,
            user: profileResult.user,
        });
    } catch (error) {
        console.error("Load Addresses Error:", error);
        res.status(500).send("Something went wrong");
    }
};

const loadAddAddress = async (req, res) => {
    const profileResult = await getProfile(req.session.userId);
    const flash = takeFlash(req);
    res.render("user/address-edit", {
        title: "Add new address",
        address: flash.address || {},
        errors: flash.errors || {},
        isEdit: false,
        returnTo: req.query.returnTo === "checkout" ? "checkout" : "",
        user: profileResult.user,
    });
};

const loadEditAddress = async (req, res) => {
    try {
        const [result, profileResult] = await Promise.all([
            getAddressById(req.session.userId, req.params.addressId),
            getProfile(req.session.userId),
        ]);
        if (!result.success) {
            return res.redirect("/addresses");
        }

        const flash = takeFlash(req);

        res.render("user/address-edit", {
            title: "Edit address",
            address: flash.address ? { ...flash.address, _id: result.address._id } : result.address,
            errors: flash.errors || {},
            isEdit: true,
            returnTo: req.query.returnTo === "checkout" ? "checkout" : "",
            user: profileResult.user,
        });
    } catch (error) {
        console.error("Load Edit Address Error:", error);
        res.status(500).send("Something went wrong");
    }
};

const addAddressController = async (req, res) => {
    try {
        const errors = validateAddress(req.body);
        if (errors) {
            return redirectWithFlash(req, res, "/addresses/add" + returnToQuery(req), { errors, address: req.body });
        }

        await addAddress(req.session.userId, {
            ...req.body,
            isDefault: req.body.isDefault === "on" || req.body.isDefault === true,
        });

        return res.redirect(nextUrl(req));
    } catch (error) {
        console.error("Add Address Error:", error);
        res.status(500).send("Something went wrong");
    }
};

const updateAddressController = async (req, res) => {
    try {
        const errors = validateAddress(req.body);
        if (errors) {
            return redirectWithFlash(req, res, `/addresses/${req.params.addressId}/edit` + returnToQuery(req), { errors, address: req.body });
        }

        const result = await updateAddress(req.session.userId, req.params.addressId, {
            ...req.body,
            isDefault: req.body.isDefault === "on" || req.body.isDefault === true,
        });

        if (!result.success) {
            return res.status(404).send(result.message);
        }

        return res.redirect(nextUrl(req));
    } catch (error) {
        console.error("Update Address Error:", error);
        res.status(500).send("Something went wrong");
    }
};

const deleteAddressController = async (req, res) => {
    try {
        const result = await deleteAddress(req.session.userId, req.params.addressId);
        if (!result.success) {
            return res.status(404).send(result.message);
        }
        return res.redirect("/addresses");
    } catch (error) {
        console.error("Delete Address Error:", error);
        res.status(500).send("Something went wrong");
    }
};

const setDefaultAddressController = async (req, res) => {
    try {
        const result = await setDefaultAddress(req.session.userId, req.params.addressId);
        if (!result.success) {
            return res.status(404).send(result.message);
        }
        return res.redirect(nextUrl(req));
    } catch (error) {
        console.error("Set Default Address Error:", error);
        res.status(500).send("Something went wrong");
    }
};

module.exports = {
    loadAddresses,
    loadAddAddress,
    loadEditAddress,
    addAddressController,
    updateAddressController,
    deleteAddressController,
    setDefaultAddressController,
};
