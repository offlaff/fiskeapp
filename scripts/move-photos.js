// Copies the older, public catch photos into the protected photo storage, so
// that a photo is shown to the same people as its catch.
//
// pins.image keeps the old address, because the previous version of the app
// reads it. The public copy is not removed here: until someone does that,
// anyone with the old address can still open it. A catch that already has a
// protected photo is skipped, so this can be run again after an interruption.
const db = require("../db");
const { getOldPhotoUrl, removePhoto, savePhoto } = require("../services/photoService");

// readOriginal gets the address in pins.image and returns the photo's bytes.
async function movePhotos({ readOriginal }) {
  const pins = await db.pins.findAll({
    include: { model: db.catchPhotos, as: "photo" },
    order: [["id", "ASC"]],
  });
  const result = { moved: [], failed: [] };
  for (const pin of pins) {
    if (pin.photo || !getOldPhotoUrl(pin.image)) {
      continue;
    }
    let storageId;
    try {
      storageId = await savePhoto(await readOriginal(pin.image));
      await db.catchPhotos.create({ pinId: pin.id, storageId });
      result.moved.push(pin.id);
    } catch {
      await removePhoto(storageId);
      result.failed.push(pin.id);
    }
  }
  return result;
}

module.exports = { movePhotos };
