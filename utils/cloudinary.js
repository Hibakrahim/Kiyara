const fs = require("fs");
const path = require("path");
const { cloudinary, isCloudinaryConfigured } = require("../config/cloudinary");

const PUBLIC_DIR = path.join(__dirname, "..", "public");
const CLOUDINARY_URL_PATTERN = /^https?:\/\/res\.cloudinary\.com\//i;

const NOT_CONFIGURED_MESSAGE =
    "Image storage is not configured. Set CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY and CLOUDINARY_API_SECRET in .env";

const isCloudinaryUrl = (value) => typeof value === "string" && CLOUDINARY_URL_PATTERN.test(value);

/**
 * Uploads an in-memory image (multer memoryStorage buffer) to Cloudinary.
 * Resolves with the Cloudinary result; use result.secure_url as the stored URL.
 */
const uploadBuffer = (buffer, { folder }) =>
    new Promise((resolve, reject) => {
        const stream = cloudinary.uploader.upload_stream(
            { folder, resource_type: "image", overwrite: false, unique_filename: true },
            (error, result) => (error ? reject(error) : resolve(result))
        );
        stream.end(buffer);
    });

/**
 * Uploads several multer files in parallel. If any of them fails, the ones
 * that did upload are removed again, so a failed request never leaves
 * orphaned images in the Cloudinary account. Resolves with an array of URLs.
 */
const uploadFiles = async (files, folder) => {
    const settled = await Promise.allSettled(files.map((f) => uploadBuffer(f.buffer, { folder })));
    const urls = settled.filter((s) => s.status === "fulfilled").map((s) => s.value.secure_url);
    const failed = settled.find((s) => s.status === "rejected");

    if (failed) {
        await deleteImages(urls);
        throw failed.reason;
    }
    return urls;
};

/**
 * "https://res.cloudinary.com/<cloud>/image/upload/v1699999999/kiyara/products/abc123.jpg"
 *   -> "kiyara/products/abc123"
 */
const extractPublicId = (url) => {
    if (!isCloudinaryUrl(url)) return null;

    const afterUpload = String(url).split("/upload/")[1];
    if (!afterUpload) return null;

    let rest = afterUpload.split("?")[0];
    const version = rest.match(/(?:^|\/)v\d+\//);
    if (version) rest = rest.slice(version.index + version[0].length);

    return rest.replace(/\.[a-zA-Z0-9]+$/, "") || null;
};

/**
 * Deletes images given their stored URLs. Handles:
 *  - Cloudinary URLs        -> removed from Cloudinary
 *  - legacy "/uploads/..."  -> removed from the old local folder (kept so a
 *                               half-migrated database can still be cleaned up)
 *  - anything else (e.g. a Google profile photo) is left alone.
 * Never throws: a failed cleanup must not break the request that triggered it.
 */
const deleteImages = async (urls = []) => {
    const list = (Array.isArray(urls) ? urls : [urls]).filter(Boolean);

    await Promise.allSettled(
        list.map(async (url) => {
            try {
                if (isCloudinaryUrl(url)) {
                    if (!isCloudinaryConfigured()) return;
                    const publicId = extractPublicId(url);
                    if (publicId) await cloudinary.uploader.destroy(publicId, { resource_type: "image", invalidate: true });
                    return;
                }

                if (typeof url === "string" && url.startsWith("/uploads/")) {
                    const uploadsRoot = path.join(PUBLIC_DIR, "uploads");
                    const target = path.join(PUBLIC_DIR, url);
                    if (target.startsWith(uploadsRoot) && fs.existsSync(target)) fs.unlinkSync(target);
                }
            } catch (error) {
                console.error("deleteImages error:", error.message);
            }
        })
    );
};

module.exports = {
    NOT_CONFIGURED_MESSAGE,
    isCloudinaryConfigured,
    isCloudinaryUrl,
    uploadBuffer,
    uploadFiles,
    extractPublicId,
    deleteImages,
};
