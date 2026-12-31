// Catch photos. They are stored where only this server can fetch them, and the
// API hands one out after checking that the viewer may see the catch.
const crypto = require("crypto");
const fs = require("fs/promises");
const path = require("path");
const cloudinary = require("cloudinary").v2;
const sharp = require("sharp");
const { AppError } = require("./errors");

const MAX_PIXELS = 50_000_000;
const MAX_SIDE = 1600;
const SMALL_SIDE = 480;
const TIMEOUT = 30000;
const PUBLIC_DIR = path.join(__dirname, "../public");
const PHOTO_HOST = "res.cloudinary.com";

cloudinary.config({ secure: true });

// Turns the image the right way, shrinks it and saves it as a new JPEG. The new
// file has none of the original's metadata, such as where it was taken.
async function cleanPhoto(buffer) {
  try {
    return await sharp(buffer, { limitInputPixels: MAX_PIXELS })
      .rotate()
      .resize({
        width: MAX_SIDE,
        height: MAX_SIDE,
        fit: "inside",
        withoutEnlargement: true,
      })
      .flatten({ background: "#fff" })
      .jpeg({ quality: 82 })
      .toBuffer();
  } catch {
    throw new AppError(
      400,
      "invalid_photo",
      "Bildet kan ikke leses. Prøv et annet bilde.",
    );
  }
}

// "authenticated" means that Cloudinary only answers to addresses signed with
// this server's secret. The address must not be given to anyone.
function getPrivateUrl(storageId, isSmall = false) {
  return cloudinary.url(storageId, {
    type: "authenticated",
    sign_url: true,
    format: "jpg",
    ...(isSmall && {
      transformation: [{ width: SMALL_SIDE, height: SMALL_SIDE, crop: "limit" }],
    }),
  });
}

async function download(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT) });
  if (!response.ok) {
    throw new Error(`the photo service answered ${response.status}`);
  }
  return Buffer.from(await response.arrayBuffer());
}

const cloudinaryStore = {
  save: (storageId, buffer) =>
    new Promise((resolve, reject) => {
      cloudinary.uploader
        .upload_stream(
          {
            public_id: storageId,
            type: "authenticated",
            resource_type: "image",
            overwrite: false,
            timeout: TIMEOUT,
          },
          (error) =>
            error ? reject(new Error(error.message ?? "failed")) : resolve(),
        )
        .end(buffer);
    }),
  read: (storageId, isSmall) => download(getPrivateUrl(storageId, isSmall)),
  remove: (storageId, type = "authenticated") =>
    cloudinary.uploader.destroy(storageId, { type, invalidate: true }),
};

// For trying the app without a photo service: PHOTO_DIR is a folder to use.
function createFolderStore(directory) {
  const getFile = (storageId) =>
    path.join(directory, `${path.basename(storageId)}.jpg`);
  return {
    async save(storageId, buffer) {
      await fs.mkdir(directory, { recursive: true });
      await fs.writeFile(getFile(storageId), buffer);
    },
    read: (storageId) => fs.readFile(getFile(storageId)),
    remove: (storageId) => fs.rm(getFile(storageId), { force: true }),
  };
}

let store =
  process.env.PHOTO_DIR && process.env.NODE_ENV !== "production"
    ? createFolderStore(process.env.PHOTO_DIR)
    : cloudinaryStore;

// Tests use this to stand in for the photo service.
function setPhotoStore(newStore) {
  store = newStore;
}

// Returns the name to save with the catch.
async function savePhoto(buffer) {
  const cleaned = await cleanPhoto(buffer);
  const storageId = `catches/${crypto.randomUUID()}`;
  try {
    await store.save(storageId, cleaned);
  } catch (error) {
    console.error("Photo upload failed:", error.message);
    throw new AppError(
      502,
      "photo_failed",
      "Bildet kunne ikke lastes opp, og fangsten er ikke lagret. Prøv igjen, eller lagre uten nytt bilde.",
    );
  }
  return storageId;
}

// A photo that is left behind is no longer reachable through the app, so a
// failure here must not stop what the person was doing.
async function removePhoto(storageId) {
  if (!storageId) {
    return;
  }
  try {
    await store.remove(storageId);
  } catch (error) {
    console.error("Photo removal failed:", error.message);
  }
}

// The name Cloudinary knows an older, public photo by. Null for a photo that is
// not in this site's own account.
function getOldStorageId(image) {
  const url = getOldPhotoUrl(image);
  const [, cloud, name] =
    url?.match(
      /^https:\/\/[^/]+\/([^/]+)\/image\/upload\/(?:v\d+\/)?(.+?)(?:\.\w+)?$/,
    ) ?? [];
  return name && cloud === cloudinary.config().cloud_name
    ? decodeURIComponent(name)
    : null;
}

// Removes a photo for good, or throws. source is a storageId or pins.image.
// The oldest photos are files in the source code, and must be removed there.
async function deletePhoto(source) {
  const isOld = /^(\/|https?:)/.test(source);
  const storageId = isOld ? getOldStorageId(source) : source;
  if (!storageId) {
    throw new Error("the photo must be removed by hand");
  }
  const answer = await store.remove(storageId, isOld ? "upload" : undefined);
  if (answer?.result && !["ok", "not found"].includes(answer.result)) {
    throw new Error(`the photo service answered ${answer.result}`);
  }
}

function getOldPhotoUrl(image) {
  const url = URL.canParse(image ?? "") ? new URL(image) : null;
  return url?.hostname === PHOTO_HOST
    ? `https://${PHOTO_HOST}${url.pathname}`
    : null;
}

// The oldest photos are files on this site.
const isLocalPhoto = (image) => image?.startsWith("/images/") ?? false;

function hasPhoto({ photo, image }) {
  return Boolean(photo) || isLocalPhoto(image) || getOldPhotoUrl(image) !== null;
}

// Cloudinary leaves out metadata when it resizes.
function readOldPhoto(image, isSmall) {
  const side = isSmall ? SMALL_SIDE : MAX_SIDE;
  return download(
    getOldPhotoUrl(image).replace(
      "/upload/",
      `/upload/c_limit,h_${side},w_${side},f_jpg/`,
    ),
  );
}

async function readPhoto({ storageId, image }, isSmall) {
  try {
    if (storageId) {
      return await store.read(storageId, isSmall);
    }
    return isLocalPhoto(image)
      ? await fs.readFile(path.join(PUBLIC_DIR, "images", path.basename(image)))
      : await readOldPhoto(image, isSmall);
  } catch (error) {
    console.error("Photo could not be fetched:", error.message);
    throw new AppError(502, "photo_unavailable", "Bildet kan ikke vises nå.");
  }
}

module.exports = {
  cleanPhoto,
  deletePhoto,
  getOldPhotoUrl,
  getPrivateUrl,
  hasPhoto,
  readPhoto,
  removePhoto,
  savePhoto,
  setPhotoStore,
};
