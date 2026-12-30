const multer = require("multer");
const { AppError } = require("./errors");

const MAX_IMAGE_SIZE = 4 * 1024 * 1024;

const PNG_SIGNATURE = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
]);
const JPEG_SIGNATURE = Buffer.from([0xff, 0xd8, 0xff]);

// The browser-supplied file name and content type can be forged, so only the
// file's own bytes decide whether it is an image.
function isJpegOrPng(buffer) {
  return [PNG_SIGNATURE, JPEG_SIGNATURE].some((signature) =>
    buffer.subarray(0, signature.length).equals(signature),
  );
}

// Uploads stay in memory until services/photoService.js has made a clean copy.
// Nothing a user sends is written to a folder this site serves.
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_IMAGE_SIZE, files: 1, fields: 20 },
});

function sendImageError(req, res, next, msg) {
  if (req.originalUrl.startsWith("/api/")) {
    return next(new AppError(400, "invalid_photo", msg));
  }
  return res.status(400).json({ success: false, errors: [{ msg }] });
}

function handleImageUpload(req, res, next) {
  upload.single("image")(req, res, (error) => {
    if (error?.code === "LIMIT_FILE_SIZE") {
      return sendImageError(
        req,
        res,
        next,
        "Bildet er for stort. Maksimal filstørrelse er 4 MB.",
      );
    }
    if (error) {
      return sendImageError(req, res, next, "Bildet kunne ikke lastes opp.");
    }
    if (req.file && !isJpegOrPng(req.file.buffer)) {
      return sendImageError(req, res, next, "Bildet må være en JPG- eller PNG-fil.");
    }
    return next();
  });
}

module.exports = { handleImageUpload };
