const express = require("express");
const router = express.Router();

const adminController = require("../../controllers/admin/adminController");
const categoryController = require("../../controllers/admin/categoryController");
const productController = require("../../controllers/admin/productController");
const orderController = require("../../controllers/admin/orderController");
const inventoryController = require("../../controllers/admin/inventoryController");
const dashboardController = require("../../controllers/admin/dashboardController");
const couponController = require("../../controllers/admin/couponController");
const offerController = require("../../controllers/admin/offerController");
const reportController = require("../../controllers/admin/reportController");
const { adminAuth, isAdminGuest } = require("../../middlewares/authMiddleware");
const uploadProductImages = require("../../middlewares/productUpload");

router.get("/login", isAdminGuest, adminController.loadLogin);
router.post("/login", isAdminGuest, adminController.loginController);
router.post("/logout", adminController.logoutController);

// Users
router.get("/dashboard", adminAuth, dashboardController.loadDashboard);
router.get("/dashboard/chart", adminAuth, dashboardController.chartData);
router.get("/users", adminAuth, adminController.loadUsers);
router.patch("/users/:userId/status", adminAuth, adminController.toggleUserStatusController);

// Categories
router.get("/categories", adminAuth, categoryController.loadCategories);
router.post("/categories", adminAuth, categoryController.addCategoryController);
router.put("/categories/:categoryId", adminAuth, categoryController.editCategoryController);
router.patch("/categories/:categoryId/listing", adminAuth, categoryController.toggleCategoryController);
router.patch("/categories/:categoryId/restore", adminAuth, categoryController.restoreCategoryController);
router.delete("/categories/:categoryId", adminAuth, categoryController.deleteCategoryController);

// Products
router.get("/products", adminAuth, productController.loadProducts);
router.get("/products/add", adminAuth, productController.loadAddProduct);
router.post("/products", adminAuth, uploadProductImages, productController.addProductController);
router.get("/products/:productId/edit", adminAuth, productController.loadEditProduct);
router.put("/products/:productId", adminAuth, uploadProductImages, productController.editProductController);
router.patch("/products/:productId/listing", adminAuth, productController.toggleProductController);
router.patch("/products/:productId/restore", adminAuth, productController.restoreProductController);
router.delete("/products/:productId", adminAuth, productController.deleteProductController);

// Orders
router.get("/orders", adminAuth, orderController.loadOrders);
router.get("/orders/:orderId", adminAuth, orderController.loadOrderDetails);
router.patch("/orders/:orderId/status", adminAuth, orderController.updateStatusController);
router.patch("/orders/:orderId/items/:itemId/returns/:returnId", adminAuth, orderController.decideReturnController);

// Inventory / stock
router.get("/inventory", adminAuth, inventoryController.loadInventory);
router.patch("/inventory/:productId", adminAuth, inventoryController.updateStockController);

// Coupons
router.get("/coupons", adminAuth, couponController.loadCoupons);
router.post("/coupons", adminAuth, couponController.createCouponController);
router.delete("/coupons/:couponId", adminAuth, couponController.deleteCouponController);

// Offers (product, category, referral)
router.get("/offers", adminAuth, offerController.loadOffers);
router.post("/offers/product", adminAuth, offerController.createProductOfferController);
router.post("/offers/category", adminAuth, offerController.createCategoryOfferController);
router.put("/offers/referral", adminAuth, offerController.saveReferralController);
router.patch("/offers/:offerId/toggle", adminAuth, offerController.toggleOfferController);
router.delete("/offers/:offerId", adminAuth, offerController.deleteOfferController);

// Sales report
router.get("/sales-report", adminAuth, reportController.loadReport);
router.get("/sales-report/download", adminAuth, reportController.downloadReport);

module.exports = router;
