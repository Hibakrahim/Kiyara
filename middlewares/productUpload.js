const multer = require("multer");
const { PRODUCT_MAX_IMAGES, PRODUCT_IMAGE_MAX_BYTES } = require("../config/constants");
const { uploadFiles, isCloudinaryConfigured, NOT_CONFIGURED_MESSAGE } = require("../utils/cloudinary");

const PRODUCT_FOLDER = "kiyara/products";
const ALLOWED_MIME_TYPES = ["image/jpeg", "image/png", "image/webp"];

// Files are kept in memory only long enough to be streamed to Cloudinary -
// nothing is ever written to this server's disk.
const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: PRODUCT_IMAGE_MAX_BYTES, files: PRODUCT_MAX_IMAGES },
    fileFilter: (req, file, cb) => {
        if (ALLOWED_MIME_TYPES.includes(file.mimetype)) return cb(null, true);
        cb(new Error("Only JPG, PNG or WEBP images are allowed"));
    },
}).array("images", PRODUCT_MAX_IMAGES);

const fail = (res, status, message) => res.status(status).json({ success: false, errors: { images: message } });

/**
 * Parses the multipart form, uploads every image to Cloudinary and exposes
 * the resulting URLs as req.uploadedImages. Errors come back as JSON because
 * the product form is submitted with fetch.
 */
const uploadProductImages = (req, res, next) => {
    upload(req, res, async (err) => {
        if (err) {
            let message = err.message || "Image upload failed";
            if (err.code === "LIMIT_FILE_SIZE") message = "Each image must be smaller than 5MB";
            if (err.code === "LIMIT_FILE_COUNT" || err.code === "LIMIT_UNEXPECTED_FILE") {
                message = `You can upload at most ${PRODUCT_MAX_IMAGES} images`;
            }
            return fail(res, 400, message);
        }

        req.uploadedImages = [];
        const files = req.files || [];
        if (!files.length) return next();

        if (!isCloudinaryConfigured()) return fail(res, 500, NOT_CONFIGURED_MESSAGE);

        try {
            req.uploadedImages = await uploadFiles(files, PRODUCT_FOLDER);
            next();
        } catch (error) {
            console.error("Cloudinary product upload failed:", error.message);
            fail(res, 502, "Could not upload the images. Please try again.");
        }
    });
};

module.exports = uploadProductImages;
