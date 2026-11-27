const multer = require("multer");

// The cropper on the client always exports a PNG blob, so the accepted
// types here are deliberately narrow and kept in sync with that.
const ALLOWED_MIME_TYPES = ["image/jpeg", "image/png", "image/gif", "image/webp"];

// Memory storage: the avatar is streamed to Cloudinary (see avatarUpload.js)
// and never touches this server's disk.
const uploadAvatar = multer({
    storage: multer.memoryStorage(),
    fileFilter: (req, file, cb) => {
        if (ALLOWED_MIME_TYPES.includes(file.mimetype)) return cb(null, true);
        cb(new Error("Only JPG, PNG, GIF, or WEBP images are allowed"));
    },
    limits: { fileSize: 3 * 1024 * 1024 }, // 3MB
});

module.exports = uploadAvatar;
