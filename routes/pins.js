const express = require("express");
const db = require("../db");

const router = express.Router();
const PinService = require("../services/pinService");
const { isAuth, isAdmin } = require("../middleware/auth");
const pinService = new PinService();
const { addMissingShares, createShare } = require("../services/catchShares");
const { deleteCatch, removeCatch } = require("../services/catchService");
const { AppError } = require("../services/errors");
const { handleImageUpload } = require("../services/imageUpload");
const { removePhoto, savePhoto } = require("../services/photoService");

// Uploads the photo, if there is one. Sends an error response and returns
// { failed: true } when the upload fails, so the user can try again.
async function uploadPhoto(req, res) {
  if (!req.file) {
    return {};
  }
  try {
    return { storageId: await savePhoto(req.file.buffer) };
  } catch (error) {
    if (!(error instanceof AppError)) {
      throw error;
    }
    res
      .status(error.status)
      .json({ success: false, errors: [{ msg: error.message }] });
    return { failed: true };
  }
}

// The forms send "null" and "undefined" when nobody has chosen a place.
function getCoordinate(value) {
  return value && Number.isFinite(Number(value)) ? Number(value) : null;
}

router.post("/add-pins", isAuth, handleImageUpload, async (req, res) => {
  const { lat, lng, length, weight, bait, name, date, baitInfo, speciesId } =
    req.body;

  const { success, errors } = pinService.validatePin({
    name,
    weight,
    length,
    bait,
    date,
    speciesId,
  });

  if (!success) {
    return res.status(400).json({ success: false, errors });
  }

  const { storageId, failed } = await uploadPhoto(req, res);
  if (failed) {
    return;
  }

  const parsedWeight = parseFloat(weight?.replace(",", "."));
  const parsedLength = parseFloat(length?.replace(",", "."));

  try {
    const pin = await db.sequelize.transaction(async (transaction) => {
      const space = await db.spaces.findOne({
        where: { valdId: req.valdId },
        transaction,
        lock: transaction.LOCK.UPDATE,
      });
      const created = await db.pins.create(
        {
          latitude: getCoordinate(lat),
          longitude: getCoordinate(lng),
          length: parsedLength,
          weight: parsedWeight,
          bait,
          name,
          date,
          published: false,
          baitInfo,
          userId: req.user.id,
          speciesId,
        },
        { transaction },
      );
      // These pages have no choice of position, and say that it is shown.
      await createShare(
        created,
        space,
        { status: "waiting", location: "exact" },
        transaction,
      );
      if (storageId) {
        await db.catchPhotos.create(
          { pinId: created.id, storageId },
          { transaction },
        );
      }
      return created;
    });
    res.json({
      success: true,
      pin: await pinService.getPinForEdit(pin.id, req.valdId),
    });
  } catch (error) {
    console.error("Saving catch failed:", error.message);
    await removePhoto(storageId);
    res.status(500).json({
      success: false,
      errors: [{ msg: "Fangsten kunne ikke lagres. Prøv igjen." }],
    });
  }
});

router.get("/", async (req, res) => {
  res.json(await pinService.getPublished(req.valdId));
});

router.delete("/:id", isAuth, async function (req, res, next) {
  const pin = await pinService.findPin(req.params.id, req.valdId);

  if (!pin) {
    return res.status(404).json({ error: "Not found" });
  }

  const isOwner = pin.userId === req.user.id;
  if (!isOwner && !req.can("catches.remove")) {
    return res.status(403).json({ error: "Unauthorized" });
  }

  // Someone else's catch only leaves the vald. The person still has it.
  await (isOwner ? deleteCatch : removeCatch)(req.user, pin.id);

  res.json({ message: "pin deleted" });
});

router.get("/myPins", isAuth, async (req, res) => {
  try {
    const myPins = await pinService.getUserFish(req.user.id, req.valdId);
    res.json(myPins);
  } catch (error) {
    res.status(500).json({ message: "server error" });
  }
});

router.get("/unpublished", isAdmin, async (req, res) => {
  await addMissingShares(
    await db.spaces.findOne({ where: { valdId: req.valdId } }),
  );
  res.json(await pinService.getWaiting(req.valdId));
});

router.post("/search", async function (req, res) {
  const { search } = req.body;
  try {
    const results = await pinService.searchName(
      search,
      req.body.year,
      req.valdId,
    );

    res.status(200).json({ results: results, totalResults: results.length });
  } catch (error) {
    console.error("Søk feila:", error.message);
    res.status(500).json({ message: "søk feilet" });
  }
});
router.patch(
  "/edit/:id",
  isAuth,
  handleImageUpload,
  async function (req, res) {
    try {
      const canApprove = req.can("catches.approve");

      const pin = await pinService.findPin(req.params.id, req.valdId);
      if (!pin) {
        return res.status(404).json({ message: "pin not found" });
      }

      const isOwner = pin.userId === req.user.id;
      if (!isOwner && !req.can("catches.correct")) {
        return res.status(403).json({ message: "unauthorized" });
      }

      const rawPin = req.body;

      const newPin = {
        name: rawPin.name,
        weight: rawPin.weight?.replace(",", "."),
        length: rawPin.length?.replace(",", "."),
        bait: rawPin.bait,
        date: rawPin.date,
        latitude: getCoordinate(rawPin.latitude),
        longitude: getCoordinate(rawPin.longitude),
        baitInfo: rawPin.baitInfo,
        speciesId: rawPin.speciesId,
      };

      const response = pinService.validatePin(newPin);
      if (!response.success) {
        return res.status(400).json(response);
      }

      const { storageId, failed } = await uploadPhoto(req, res);
      if (failed) {
        return;
      }

      // Only those who approve decide what is published. When the owner changes a
      // catch, it goes back to the approval queue.
      const published = canApprove
        ? rawPin.published === undefined
          ? pin.share.status === "approved"
          : rawPin.published === "true"
        : false;

      try {
        const replaced = await pinService.updatePin(pin.id, req.valdId, {
          ...newPin,
          weight: parseFloat(newPin.weight),
          length: parseFloat(newPin.length),
          storageId,
          published,
        });
        await removePhoto(replaced);
      } catch (error) {
        await removePhoto(storageId);
        throw error;
      }

      res.status(200).json({ success: true, published });
    } catch (err) {
      console.error("Update failed:", err.message);
      res.status(500).json({
        success: false,
        errors: [{ msg: "Endringene kunne ikke lagres. Prøv igjen." }],
      });
    }
  },
);

module.exports = router;
