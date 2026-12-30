const crypto = require("crypto");
const cloudinary = require("cloudinary").v2;

// Return "https" URLs by setting secure: true
cloudinary.config({
  secure: true,
});

// Uploads an image buffer and returns its URL. Throws if the upload fails.
function uploadImage(buffer) {
  const options = {
    public_id: `image_${crypto.randomUUID()}`,
    resource_type: "image",
    allowed_formats: ["jpg", "png"],
    overwrite: false,
    timeout: 30000,
  };

  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      options,
      (error, result) => {
        if (error) {
          return reject(new Error(error.message || "Cloudinary upload failed"));
        }
        if (!result?.secure_url) {
          return reject(new Error("Cloudinary returned no image URL"));
        }
        return resolve(result.secure_url);
      },
    );
    stream.end(buffer);
  });
}

module.exports = { uploadImage };
