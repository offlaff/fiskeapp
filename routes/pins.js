const express = require("express");
const db = require("../db");

const router = express.Router();
const PinService = require("../services/pinService");
const { isAuth, isAdmin } = require("../middleware/auth");
const pinService = new PinService();
const { uploadImage } = require("../cloudinary");
const { handleImageUpload } = require("../services/imageUpload");

// Uploads the photo, if there is one. Sends an error response and returns
// { failed: true } when the upload fails, so the user can try again.
async function uploadPhoto(req, res) {
  if (!req.file) {
    return {};
  }
  try {
    return { image: await uploadImage(req.file.buffer) };
  } catch (error) {
    console.error("Image upload failed:", error.message);
    res.status(502).json({
      success: false,
      errors: [
        {
          msg: "Bildet kunne ikke lastes opp, og fangsten er ikke lagret. Prøv igjen, eller lagre uten nytt bilde.",
        },
      ],
    });
    return { failed: true };
  }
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

  const { image, failed } = await uploadPhoto(req, res);
  if (failed) {
    return;
  }

  const parsedWeight = parseFloat(weight?.replace(",", "."));
  const parsedLength = parseFloat(length?.replace(",", "."));

  try {
    const result = await db.pins.create({
      latitude: lat,
      longitude: lng,
      length: parsedLength,
      weight: parsedWeight,
      bait,
      name,
      date,
      published: false,
      image,
      baitInfo,
      userId: req.user.id,
      valdId: req.valdId,
      speciesId: speciesId,
    });

    res.json({ success: true, pin: result });
  } catch (error) {
    console.error("Saving catch failed:", error.message);
    res.status(500).json({
      success: false,
      errors: [{ msg: "Fangsten kunne ikke lagres. Prøv igjen." }],
    });
  }
});

router.get("/", async (req, res) => {
  const result = await db.sequelize.query(
    "SELECT * from pins WHERE published = true AND valdId = :valdId;",
    { replacements: { valdId: req.vald.id } },
  );
  res.json(result[0]);
});

router.delete("/:id", isAuth, async function (req, res, next) {
  const pin = await db.pins.findOne({
    where: { id: req.params.id, valdId: req.valdId },
  });

  if (!pin) {
    return res.status(404).json({ error: "Not found" });
  }

  const isOwner = pin.userId === req.user.id;
  if (!isOwner && req.user.role !== "admin") {
    return res.status(403).json({ error: "Unauthorized" });
  }

  await pin.destroy();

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
  const result = await db.sequelize.query(
    "select * from pins WHERE published = false AND valdId = :valdId;",
    { replacements: { valdId: req.valdId } },
  );
  res.json(result[0]);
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
      const user = await db.users.findByPk(req.user.id);
      const isAdmin = user.role === "admin";

      const pin = await db.pins.findOne({
        where: { id: req.params.id, valdId: req.valdId },
      });
      if (!pin) {
        return res.status(404).json({ message: "pin not found" });
      }

      const isOwner = pin.userId === req.user.id;
      if (!isOwner && !isAdmin) {
        return res.status(403).json({ message: "unauthorized" });
      }

      const rawPin = req.body;

      const newPin = {
        name: rawPin.name,
        weight: rawPin.weight?.replace(",", "."),
        length: rawPin.length?.replace(",", "."),
        bait: rawPin.bait,
        date: rawPin.date,
        latitude: rawPin.latitude,
        longitude: rawPin.longitude,
        baitInfo: rawPin.baitInfo,
        valdId: req.valdId,
        speciesId: rawPin.speciesId,
      };

      const response = pinService.validatePin(newPin);
      if (!response.success) {
        return res.status(400).json(response);
      }

      const { image, failed } = await uploadPhoto(req, res);
      if (failed) {
        return;
      }

      // Only an admin decides what is published. When the owner changes a
      // catch, it goes back to the approval queue.
      const published = isAdmin
        ? rawPin.published === undefined
          ? pin.published
          : rawPin.published === "true"
        : false;

      await pinService.updatePin({
        ...newPin,
        id: parseInt(req.params.id),
        weight: parseFloat(newPin.weight),
        length: parseFloat(newPin.length),
        image,
        published,
      });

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
