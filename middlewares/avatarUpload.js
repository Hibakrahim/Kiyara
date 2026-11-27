const uploadAvatar = require("./upload");
const { uploadFiles, isCloudinaryConfigured, NOT_CONFIGURED_MESSAGE } = require("../utils/cloudinary");

const AVATAR_FOLDER = "kiyara/avatars";

/**
 * Parses the avatar, uploads it to Cloudinary and exposes the URL as
 * req.uploadedAvatar. Upload errors turn into a redirect back to the edit
 * page with a readable message (instead of a crash page).
 */
const handleAvatarUpload = (req, res, next) => {
    const back = (message) => res.redirect(`/profile/edit?uploadError=${encodeURIComponent(message)}`);

    uploadAvatar.single("avatar")(req, res, async (err) => {
        if (err) {
            return back(
                err.code === "LIMIT_FILE_SIZE"
                    ? "Image must be smaller than 3MB."
                    : err.message || "Image upload failed. Please try a different file."
            );
        }

        req.uploadedAvatar = null;
        if (!req.file) return next();

        if (!isCloudinaryConfigured()) return back(NOT_CONFIGURED_MESSAGE);

        try {
            const [url] = await uploadFiles([req.file], AVATAR_FOLDER);
            req.uploadedAvatar = url;
            next();
        } catch (error) {
            console.error("Cloudinary avatar upload failed:", error.message);
            back("Could not upload your photo. Please try again.");
        }
    });
};

module.exports = handleAvatarUpload;
