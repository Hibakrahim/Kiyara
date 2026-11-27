const express = require("express");
const router = express.Router();
const passport = require("passport");

const userController = require("../../controllers/user/userController");
const profileController = require("../../controllers/user/profileController");
const addressController = require("../../controllers/user/addressController");
const googleAuthController = require("../../controllers/user/googleAuthController");
const productController = require("../../controllers/user/productController");
const cartController = require("../../controllers/user/cartController");
const wishlistController = require("../../controllers/user/wishlistController");
const checkoutController = require("../../controllers/user/checkoutController");
const orderController = require("../../controllers/user/orderController");
const paymentController = require("../../controllers/user/paymentController");
const walletController = require("../../controllers/user/walletController");

const { userAuth, isGuest } = require("../../middlewares/authMiddleware");
const handleAvatarUpload = require("../../middlewares/avatarUpload");

// Home - visible to everyone, logged in or not (profile icon prompts login if guest)
router.get("/", userController.loadHome);

// Storefront - public (guests can browse; cart/wishlist/reviews need login)
router.get("/products", productController.loadProducts);
router.get("/products/:productId/availability", productController.productAvailabilityController);
router.get("/products/:productId", productController.loadProductDetails);
router.put("/products/:productId/reviews", userAuth, productController.submitReviewController);

// Cart
router.get("/cart", userAuth, cartController.loadCart);
router.post("/cart/items", userAuth, cartController.addToCartController);
router.patch("/cart/items/:productId", userAuth, cartController.updateQuantityController);
router.delete("/cart/items/:productId", userAuth, cartController.removeFromCartController);

// Checkout and orders
router.get("/checkout", userAuth, checkoutController.loadCheckout);
router.post("/checkout/coupon", userAuth, checkoutController.applyCouponController);
router.delete("/checkout/coupon", userAuth, checkoutController.removeCouponController);
router.post("/orders", userAuth, checkoutController.placeOrderController);

// Online payments (Razorpay popup + PayPal redirect) and retry
router.post("/payments/razorpay/verify", userAuth, paymentController.verifyRazorpayController);
router.get("/payments/paypal/return", userAuth, paymentController.paypalReturnController);
router.get("/payments/paypal/cancel", userAuth, paymentController.paypalCancelController);
router.post("/payments/:orderId/abandon", userAuth, paymentController.abandonPaymentController);
router.get("/orders/:orderId/payment-failed", userAuth, paymentController.loadPaymentFailed);
router.post("/orders/:orderId/retry-payment", userAuth, paymentController.retryPaymentController);

// Wallet and referral invite link
router.get("/wallet", userAuth, walletController.loadWallet);
router.get("/r/:token", isGuest, userController.referralLink);
router.get("/orders", userAuth, orderController.loadOrders);
router.get("/orders/:orderId/success", userAuth, orderController.loadOrderSuccess);
router.get("/orders/:orderId/invoice", userAuth, orderController.downloadInvoice);
router.patch("/orders/:orderId/cancel", userAuth, orderController.cancelOrderController);
router.patch("/orders/:orderId/items/:itemId/cancel", userAuth, orderController.cancelOrderItemController);
router.post("/orders/:orderId/items/:itemId/return", userAuth, orderController.returnItemController);
router.post("/orders/:orderId/return", userAuth, orderController.returnOrderController);
router.get("/orders/:orderId", userAuth, orderController.loadOrderDetails);

// Wishlist
router.get("/wishlist", userAuth, wishlistController.loadWishlist);
router.post("/wishlist", userAuth, wishlistController.addWishlistController);
router.delete("/wishlist/:productId", userAuth, wishlistController.removeWishlistController);

// Guest Auth Routes
router.get("/signup", isGuest, userController.loadSignup);
router.post("/signup", isGuest, userController.signup);

router.get("/login", isGuest, userController.loadLogin);
router.post("/login", isGuest, userController.login);

router.get("/otp", userController.loadOtp);
router.post("/otp", userController.verifyOtp);
router.post("/resend-otp", userController.resendOtp);

router.get("/forgot-password", isGuest, userController.loadForgotPassword);
router.post("/forgot-password", isGuest, userController.forgotPasswordController);

router.get("/reset-password", userController.loadResetPassword);
router.patch("/reset-password", userController.resetPasswordController);

router.post("/logout", userController.logout);

// Google SSO - prompt: "select_account" forces the Google account chooser
// every time, instead of silently signing back in to whichever Google
// account the browser last used.
router.get(
    "/auth/google",
    passport.authenticate("google", { scope: ["profile", "email"], session: false, prompt: "select_account" })
);
router.get("/auth/google/callback", googleAuthController.googleCallback);

// Profile
router.get("/profile", userAuth, profileController.loadProfile);
router.get("/profile/edit", userAuth, profileController.loadEditProfile);
router.put("/profile/edit", userAuth, handleAvatarUpload, profileController.updateProfileController);

router.get("/profile/account-settings", userAuth, profileController.loadAccountSettings);

router.get("/profile/change-password", userAuth, profileController.loadChangePassword);
router.patch("/profile/change-password", userAuth, profileController.changePasswordController);

router.get("/profile/change-email", userAuth, profileController.loadChangeEmail);
router.post("/profile/change-email", userAuth, profileController.requestEmailChangeController);
router.get("/profile/change-email/verify", userAuth, profileController.loadVerifyEmailChange);
router.post("/profile/change-email/verify", userAuth, profileController.confirmEmailChangeController);
router.post("/profile/change-email/resend", userAuth, profileController.resendChangeEmailOtpController);

router.delete("/profile", userAuth, profileController.deleteAccountController);

// Address Management
router.get("/addresses", userAuth, addressController.loadAddresses);
router.get("/addresses/add", userAuth, addressController.loadAddAddress);
router.post("/addresses", userAuth, addressController.addAddressController);
router.get("/addresses/:addressId/edit", userAuth, addressController.loadEditAddress);
router.put("/addresses/:addressId", userAuth, addressController.updateAddressController);
router.delete("/addresses/:addressId", userAuth, addressController.deleteAddressController);
router.patch("/addresses/:addressId/default", userAuth, addressController.setDefaultAddressController);

module.exports = router;
