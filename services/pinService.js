// Catches on the old /s/:site pages. Who sees what comes from catch_shares, as
// in the new app.
const db = require("../db");
const { QueryTypes } = require("sequelize");
const { SHOWN } = require("./catchService");
const { updateShare } = require("./catchShares");

// Everything the old pages get to know about a catch.
const COLUMNS = `SELECT pins.id, pins.name, pins.length, pins.weight, pins.bait,
  pins.baitInfo, pins.date, pins.speciesId, species.name AS speciesName,
  catch_shares.status = 'approved' AS published,
  IF(:showsHidden OR catch_shares.location = 'exact', pins.latitude, NULL)
    AS latitude,
  IF(:showsHidden OR catch_shares.location = 'exact', pins.longitude, NULL)
    AS longitude,
  CASE
    WHEN pins.moderation <> 'visible' THEN NULL
    WHEN catch_photos.id IS NULL THEN pins.image
    ELSE CONCAT('/api/v1/catches/', pins.id, '/photo?v=', catch_photos.id)
  END AS image`;

const TABLES = `FROM pins
  JOIN catch_shares ON catch_shares.pinId = pins.id
  JOIN spaces ON spaces.id = catch_shares.spaceId AND spaces.valdId = :valdId
    AND spaces.status = 'active'
  LEFT JOIN species ON species.id = pins.speciesId
  LEFT JOIN catch_photos ON catch_photos.pinId = pins.id`;

const IS_PUBLIC = `catch_shares.status = 'approved' AND spaces.publicCatches
  AND pins.moderation <> 'hidden'`;

class PinService {
  async #find(valdId, where, { showsHidden = false, ...replacements } = {}) {
    const rows = await db.sequelize.query(
      `${COLUMNS} ${TABLES} WHERE ${where}`,
      {
        replacements: { valdId, showsHidden, ...replacements },
        type: QueryTypes.SELECT,
      },
    );
    return rows.map((row) => ({ ...row, published: Boolean(row.published) }));
  }

  // What anyone may see.
  async getPublished(valdId) {
    const rows = await this.#find(valdId, IS_PUBLIC);
    // The React version of the old map page compares published with 1.
    return rows.map((row) => ({ ...row, published: 1 }));
  }

  async getPublishedPin(id, valdId) {
    const [pin] = await this.#find(valdId, `${IS_PUBLIC} AND pins.id = :id`, {
      id: Number(id) || 0,
    });
    return pin;
  }

  searchName(search, years, valdId) {
    const hasYears = Array.isArray(years) && years.length > 0;
    return this.#find(
      valdId,
      `${IS_PUBLIC} AND pins.name LIKE :search
      ${hasYears ? "AND YEAR(pins.date) IN (:years)" : ""}`,
      { search: `%${search}%`, ...(hasYears && { years: years.map(Number) }) },
    );
  }

  // For those who approve, and for the person who registered the catch.
  getWaiting(valdId) {
    return this.#find(
      valdId,
      "catch_shares.status = 'waiting' AND pins.moderation <> 'hidden'",
      { showsHidden: true },
    );
  }

  async getPinForEdit(id, valdId) {
    const [pin] = await this.#find(valdId, "pins.id = :id", {
      id: Number(id) || 0,
      showsHidden: true,
    });
    return pin;
  }

  getUserFish(userId, valdId) {
    return this.#find(
      valdId,
      `catch_shares.status <> 'approved' AND pins.userId = :userId
      ORDER BY pins.createdAt DESC`,
      { userId, showsHidden: true },
    );
  }

  // Someone else's catch that is hidden after a report cannot be opened here.
  canCorrect(pin, req) {
    return (
      pin.userId === req.user.id ||
      (req.can("catches.correct") && pin.moderation !== "hidden")
    );
  }

  // The catch itself, for changing it.
  findPin(id, valdId, options) {
    return db.pins.findOne({
      where: { id: Number(id) || 0 },
      include: [
        {
          model: db.catchShares,
          as: "share",
          required: true,
          include: { model: db.spaces, where: { valdId, status: "active" } },
        },
        { model: db.catchPhotos, as: "photo" },
      ],
      ...options,
    });
  }

  // Years that have published catches, plus the current year. The current and
  // previous year are selected by default.
  async getYearFilters(valdId, now = new Date()) {
    const currentYear = Number(
      new Intl.DateTimeFormat("en", {
        year: "numeric",
        timeZone: "Europe/Oslo",
      }).format(now),
    );
    const rows = await db.sequelize.query(
      `SELECT DISTINCT YEAR(pins.date) AS year ${TABLES}
      WHERE ${IS_PUBLIC} AND pins.date IS NOT NULL`,
      { replacements: { valdId }, type: QueryTypes.SELECT },
    );
    const years = [
      ...new Set([...rows.map((row) => row.year), currentYear]),
    ].sort((a, b) => a - b);

    return { years, defaultYears: [currentYear - 1, currentYear] };
  }

  validatePin(options) {
    const { name, weight, length, bait, date, speciesId } = options;
    const errorArray = [];
    if (!name || typeof name !== "string") {
      errorArray.push({
        msg: "Må inkludere navn",
      });
    }
    const parsedWeight = parseFloat(weight?.replace(",", "."));
    if (!weight || isNaN(parsedWeight)) {
      errorArray.push({ msg: "Vekt på fisk må være et gyldig tall, Eks: 5,8" });
    }
    const parsedLength = parseFloat(length?.replace(",", "."));
    if (!length || isNaN(parsedLength)) {
      errorArray.push({ msg: "Lengde på fisk skal kun være tall, Eks: 103" });
    }
    if (!bait) {
      errorArray.push({
        msg: "Agn må inkluderes",
      });
    }
    if (!date || isNaN(Date.parse(date))) {
      errorArray.push({
        msg: `Gyldig dato må inkluderes, format: YYYY-MM-DD. Mottatt: ${date}`,
      });
    }
    if (!speciesId) {
      errorArray.push({ msg: "Fiskeslag må inkluderes" });
    }
    if (!bait) {
      errorArray.push({
        msg: "Agn må inkluderes",
      });
    }
    return {
      success: errorArray.length === 0,
      errors: errorArray,
    };
  }

  // Fields that are missing keep their value. Returns the photo that was
  // replaced, for the caller to remove.
  async updatePin(id, valdId, { published, storageId, ...changes }) {
    return db.sequelize.transaction(async (transaction) => {
      await db.spaces.findOne({
        where: { valdId },
        transaction,
        lock: transaction.LOCK.UPDATE,
      });
      const pin = await this.findPin(id, valdId, { transaction });
      if (!pin) {
        return undefined;
      }
      const values = Object.fromEntries(
        Object.entries(changes).filter(
          ([key, value]) => value || (key === "baitInfo" && value === ""),
        ),
      );
      const oldPhoto = storageId ? pin.photo : null;
      await pin.update(
        {
          ...values,
          ...(storageId && { image: null }),
          ...(storageId && pin.moderation === "photo_hidden" && SHOWN),
        },
        { transaction },
      );
      await updateShare(
        pin,
        pin.share,
        pin.share.space,
        {
          revision: pin.share.revision + 1,
          status: published ? "approved" : "waiting",
          reviewNote: null,
        },
        transaction,
      );
      await oldPhoto?.destroy({ transaction });
      if (storageId) {
        await db.catchPhotos.create({ pinId: pin.id, storageId }, { transaction });
      }
      return oldPhoto?.storageId;
    });
  }
}

module.exports = PinService;
