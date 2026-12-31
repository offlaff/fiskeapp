// Everything the app knows about one person, as a zip file: konto.json,
// fangster.csv for Excel, and the photos. It never says who else did something,
// such as who returned a catch.
//
// A new table with personal data belongs here too.
const { Zip, ZipPassThrough } = require("fflate");
const { Op } = require("sequelize");
const db = require("../db");
const { toCsv } = require("./catchOverview");
const { DETAILS, SHARE, describeCatch } = require("./catchService");
const { hasPhoto, readPhoto } = require("./photoService");

const TYPES = { group: "gruppe", vald: "vald" };

function describeAccount(user) {
  return {
    navn: user.fullName,
    brukernavn: user.username,
    epost: user.email,
    epostBekreftet: user.emailVerifiedAt,
    telefon: user.phone,
    kontoLaget: user.createdAt,
  };
}

function describeOwnCatch(item, pin) {
  return {
    nummer: item.id,
    registrert: pin.createdAt,
    fisker: item.name,
    dato: item.date,
    art: item.speciesName,
    vektKg: item.weight,
    lengdeCm: item.length,
    agn: item.bait,
    merOmAgnet: item.baitInfo,
    sluppetUt: item.released,
    breddegrad: pin.latitude,
    lengdegrad: pin.longitude,
    stedetErSkjult: item.location === "hidden",
    registrertI: item.space?.name ?? null,
    status: item.status,
    beskjedFraDenSomGodkjenner: item.reviewNote ?? null,
  };
}

async function readAccount(user) {
  const [memberships, sessions, invitations, log] = await Promise.all([
    db.memberships.findAll({
      where: { userId: user.id },
      include: { model: db.spaces },
    }),
    db.sessions.findAll({ where: { userId: user.id } }),
    db.invitations.findAll({
      where: { createdById: user.id },
      include: { model: db.spaces },
    }),
    db.auditLog.findAll({
      where: { [Op.or]: [{ actorId: user.id }, { targetUserId: user.id }] },
      include: { model: db.spaces },
      order: [["id", "ASC"]],
    }),
  ]);
  return {
    konto: describeAccount(user),
    grupperOgVald: memberships.map(({ space, role, status, createdAt }) => ({
      navn: space.name,
      type: TYPES[space.type],
      rolle: role,
      status,
      siden: createdAt,
    })),
    innlogginger: sessions.map(({ createdAt, expiresAt }) => ({
      tid: createdAt,
      varerTil: expiresAt,
    })),
    invitasjonerDuHarLaget: invitations.map((invitation) => ({
      til: invitation.space.name,
      laget: invitation.createdAt,
      varerTil: invitation.expiresAt,
      brukt: invitation.useCount,
    })),
    logg: log.map((row) => ({
      tid: row.createdAt,
      hendelse: row.action,
      sted: row.space?.name ?? null,
      gjortAv: row.actorId === user.id ? "deg" : "en annen",
      detaljer: row.details,
    })),
  };
}

// Reads everything except the photos, so that an error can still be answered
// with a message. The photos are fetched one at a time while the file is sent.
async function exportAccount(user) {
  const [account, pins] = await Promise.all([
    readAccount(user),
    db.pins.findAll({
      where: { userId: user.id },
      include: [...DETAILS, SHARE],
      order: [
        ["date", "ASC"],
        ["id", "ASC"],
      ],
    }),
  ]);
  return createZip(account, pins, user);
}

async function* createZip(account, pins, user) {
  let chunks = [];
  const zip = new Zip((error, chunk) => {
    if (error) throw error;
    chunks.push(Buffer.from(chunk));
  });
  const add = (name, content) => {
    const file = new ZipPassThrough(name);
    zip.add(file);
    file.push(content, true);
    const ready = chunks;
    chunks = [];
    return ready;
  };

  const items = pins.map((pin) => describeCatch(pin, user, null));
  yield* add("fangster.csv", Buffer.from(toCsv(items)));

  const catches = [];
  for (const [index, pin] of pins.entries()) {
    let photo = null;
    if (hasPhoto(pin)) {
      const name = `bilder/${pin.id}.jpg`;
      const content = await readPhoto({
        storageId: pin.photo?.storageId,
        image: pin.image,
      }).then(Buffer.from, () => null);
      if (content) {
        yield* add(name, content);
      }
      photo = content
        ? name
        : "Bildet kunne ikke hentes. Last ned på nytt senere.";
    }
    catches.push({ ...describeOwnCatch(items[index], pin), bilde: photo });
  }
  yield* add(
    "konto.json",
    Buffer.from(JSON.stringify({ ...account, fangster: catches }, null, 2)),
  );
  zip.end();
  yield* chunks;
}

module.exports = { exportAccount };
