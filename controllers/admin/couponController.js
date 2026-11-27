const { getCoupons, createCoupon, deleteCoupon } = require("../../services/user/couponService");

const loadCoupons = async (req, res) => {
    try {
        const result = await getCoupons({ search: req.query.search, page: req.query.page });
        res.render("admin/coupons", { title: "Coupon Management", ...result });
    } catch (error) {
        console.error("Load Coupons Error:", error);
        res.status(500).send("Something went wrong");
    }
};

const createCouponController = async (req, res) => {
    try {
        const result = await createCoupon(req.body);
        res.status(result.success ? 201 : 400).json({ success: result.success, message: result.message, errors: result.errors });
    } catch (error) {
        console.error("Create Coupon Error:", error);
        res.status(500).json({ success: false, message: "Something went wrong" });
    }
};

const deleteCouponController = async (req, res) => {
    try {
        const result = await deleteCoupon(req.params.couponId);
        res.status(result.success ? 200 : 404).json(result);
    } catch (error) {
        console.error("Delete Coupon Error:", error);
        res.status(500).json({ success: false, message: "Something went wrong" });
    }
};

module.exports = { loadCoupons, createCouponController, deleteCouponController };
