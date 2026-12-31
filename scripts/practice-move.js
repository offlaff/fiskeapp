// Practises moving the valds to the new app, on a copy made from a backup, and
// compares everything before and after.
//
//   npm run db:practice -- /path/to/backup fiskeapp_practice
//   npm run db:practice -- /path/to/backup fiskeapp_practice kvaestad
//
// The second one also adds the old accounts without a vald to that vald, as
// npm run vald:setup does with --add-old-accounts.
//
// It only works on a database server on this computer, creates the database if
// needed, and refuses one that has tables. The photos are copied from the
// backup to a new folder, never to the real photo storage.
//
// The report has only numbers and ids. The database and the photo folder hold
// personal data, so delete them afterwards.
require("dotenv").config({ quiet: true });
const fs = require("fs");
const os = require("os");
const path = require("path");
const mysql = require("mysql2/promise");
const { getDatabaseConfig } = require("../config/database");
const { migrate } = require("./migrate");
const { restore } = require("./restore");

const LOCAL_HOSTS = ["127.0.0.1", "localhost", "::1"];
const TABLES = ["valds", "species", "users", "pins"];
const SITE_FILES = path.join(__dirname, "../public");

async function readTables(connection) {
  const tables = {};
  for (const table of TABLES) {
    [tables[table]] = await connection.query("SELECT * FROM ?? ORDER BY id", [
      table,
    ]);
  }
  return tables;
}

const getIds = (rows) => rows.map((row) => row.id).sort((a, b) => a - b);
const isSame = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function countBy(rows, getKey) {
  const counts = {};
  for (const row of rows) {
    const key = String(getKey(row));
    counts[key] = (counts[key] ?? 0) + 1;
  }
  return Object.fromEntries(Object.entries(counts).sort());
}

// Every old row must still be there, with every old value.
function compareRows(before, after, problems) {
  for (const table of TABLES) {
    const found = new Map(after[table].map((row) => [row.id, row]));
    if (found.size !== before[table].length) {
      problems.push(
        `${table}: ${before[table].length} rows before, ${found.size} after`,
      );
    }
    for (const row of before[table]) {
      const changed = Object.keys(row).filter(
        (column) => !isSame(row[column], found.get(row.id)?.[column]),
      );
      if (changed.length > 0) {
        problems.push(`${table} ${row.id}: ${changed.join(", ")} differs`);
      }
    }
  }
}

// One place per vald, one membership per user in a vald, and one share per
// catch in a vald, each with the same rights as before.
async function compareCopies(connection, before, problems) {
  const compare = (what, expected, found) => {
    const missing = expected.filter((row) => !found.includes(row));
    const extra = found.filter((row) => !expected.includes(row));
    missing.forEach((row) => problems.push(`${what} missing: ${row}`));
    extra.forEach((row) => problems.push(`${what} not expected: ${row}`));
    if (found.length !== expected.length) {
      problems.push(`${what}: expected ${expected.length}, got ${found.length}`);
    }
  };
  const read = async (sql) =>
    (await connection.query(sql))[0].map((row) => Object.values(row).join(" "));

  compare(
    "Vald (id, address)",
    before.valds.map((vald) => `${vald.id} ${vald.site}`),
    await read("SELECT valdId, slug FROM spaces WHERE type = 'vald'"),
  );
  compare(
    "Membership (user, vald, role)",
    before.users
      .filter((user) => user.valdId)
      .map(
        (user) =>
          `${user.id} ${user.valdId} ${user.role === "admin" ? "admin" : "member"} active`,
      ),
    await read(
      `SELECT userId, valdId, role, memberships.status
      FROM memberships JOIN spaces ON spaces.id = spaceId`,
    ),
  );
  compare(
    "Catch in a vald (catch, vald, status, position)",
    before.pins
      .filter((pin) => pin.valdId)
      .map(
        (pin) =>
          `${pin.id} ${pin.valdId} ${pin.published ? "approved" : "waiting"} exact`,
      ),
    await read(
      `SELECT pinId, valdId, catch_shares.status, location
      FROM catch_shares JOIN spaces ON spaces.id = spaceId`,
    ),
  );
}

// Asks the app itself what each person sees, and compares it with what the old
// app showed them.
async function compareAudience(before, problems) {
  const db = require("../db");
  const PinService = require("../services/pinService");
  const { listCatches, listOwnCatches, listWaiting } = require("../services/catchService");
  const check = (what, expected, found) => {
    if (!isSame(expected, found)) {
      problems.push(
        `${what}: expected catches ${expected.join(", ") || "none"}, got ${found.join(", ") || "none"}`,
      );
    }
  };

  for (const vald of before.valds) {
    const pins = before.pins.filter((pin) => pin.valdId === vald.id);
    const shown = getIds(pins.filter((pin) => pin.published));
    const waiting = getIds(pins.filter((pin) => !pin.published));

    const old = await new PinService().getPublished(vald.id);
    check(`Visitor on /s/${vald.site}`, shown, getIds(old));
    const { catches, isCut } = await listCatches(null, vald.site, {});
    if (isCut) {
      problems.push(`${vald.site} has more catches than the list can show`);
    }
    check(`Visitor in the new app, ${vald.site}`, shown, getIds(catches));
    for (const item of catches) {
      const pin = pins.find((row) => row.id === item.id);
      if (
        pin?.latitude !== (item.position?.latitude ?? null) ||
        pin?.longitude !== (item.position?.longitude ?? null)
      ) {
        problems.push(`Catch ${item.id}: visitors see another position`);
      }
    }

    for (const { id, role } of before.users.filter((u) => u.valdId === vald.id)) {
      const user = await db.users.findByPk(id);
      const seen = await listCatches(user, vald.site, {});
      const own = pins.filter((pin) => pin.userId === id && !pin.published);
      check(
        `User ${id} in ${vald.site}`,
        [...shown, ...getIds(own)].sort((a, b) => a - b),
        getIds(seen.catches),
      );
      const queue = await listWaiting(user, vald.site).catch((error) => {
        if (error.status === 403) return null;
        throw error;
      });
      if (role === "admin") {
        check(`Approval queue for admin ${id}`, waiting, getIds(queue ?? []));
      } else if (queue) {
        problems.push(`User ${id} can open the approval queue`);
      }
    }
  }
  for (const { id } of before.users) {
    check(
      `User ${id}'s own catches`,
      getIds(before.pins.filter((pin) => pin.userId === id)),
      getIds(await listOwnCatches({ id })),
    );
  }
}

// What people log in with today must still find their own account.
async function compareLogins(before, problems) {
  const AuthService = require("../services/authService");
  const authService = new AuthService();
  for (const user of before.users) {
    for (const column of ["username", "email"]) {
      if (!user[column]?.trim()) continue;
      const found = await authService.findAccount(user[column]);
      if (found?.id !== user.id) {
        problems.push(
          `User ${user.id}: the ${column} finds ${found ? `user ${found.id}` : "nobody"} at login`,
        );
      }
    }
  }
}

// Adds the old accounts, and checks that nothing else changes for anyone.
async function practiseOldAccounts(connection, slug, before, problems) {
  const { setupVald } = require("./setup-vald");
  const vald = before.valds.find(({ site }) => site === slug);
  if (!vald) {
    throw new Error(`The backup has no vald called ${slug}.`);
  }
  const options = { slug, addsOldAccounts: true };
  const { added } = await setupVald(options);
  const without = getIds(before.users.filter((user) => !user.valdId));
  if (!isSame(added, without)) {
    problems.push(`Old accounts: expected ${without.join(", ")}, added ${added.join(", ")}`);
  }
  if ((await setupVald(options)).added.length > 0) {
    problems.push("Old accounts were added twice");
  }
  const expected = {
    ...before,
    users: before.users.map((user) =>
      user.valdId ? user : { ...user, valdId: vald.id, role: "user" },
    ),
  };
  await compareCopies(connection, expected, problems);
  await compareAudience(expected, problems);
  return added;
}

// Copies the photos from the backup, then opens each one the way the app does.
async function practisePhotos({ directory, photoDirectory, before, problems }) {
  const photoService = require("../services/photoService");
  photoService.setPhotoStore(photoService.createFolderStore(photoDirectory));
  const { movePhotos } = require("./move-photos");
  const { getPhoto } = require("../services/catchService");
  const db = require("../db");

  const manifest = JSON.parse(
    fs.readFileSync(path.join(directory, "backup.json"), "utf8"),
  );
  const files = new Map(
    manifest.photos
      .filter((photo) => photo.status === "saved")
      .map((photo) => [photo.image, photo.file]),
  );
  const readOriginal = async (image) => {
    if (!files.has(image)) {
      throw new Error("not in the backup");
    }
    return fs.promises.readFile(
      path.join(directory, "photos", path.basename(files.get(image))),
    );
  };
  const { moved, failed } = await movePhotos({ readOriginal });
  failed.forEach((id) => problems.push(`Catch ${id}: the photo was not moved`));
  const again = await movePhotos({ readOriginal });
  if (again.moved.length > 0) {
    problems.push(`Photos: ${again.moved.length} moved twice`);
  }

  const pins = new Map(before.pins.map((pin) => [pin.id, pin]));
  for (const id of moved) {
    const { published, valdId, userId } = pins.get(id);
    const open = async (user) => {
      const { read } = await getPhoto(user, id, false);
      return read();
    };
    const visitor = await open(null).catch((error) => {
      if (error.status === 404) return null;
      throw error;
    });
    if (Boolean(visitor) !== Boolean(published && valdId)) {
      problems.push(`Catch ${id}: visitors ${visitor ? "can" : "cannot"} open the photo`);
    }
    if (!visitor && userId) {
      await open({ id: userId }).catch(() =>
        problems.push(`Catch ${id}: its owner cannot open the photo`),
      );
    }
  }
  const total = await db.catchPhotos.count();
  if (total !== moved.length) {
    problems.push(`Photos: ${moved.length} moved, ${total} in the database`);
  }

  const rest = before.pins.filter(
    (pin) => pin.image && !photoService.getOldPhotoUrl(pin.image),
  );
  const isOnSite = ({ image }) =>
    image.startsWith("/images/") &&
    fs.existsSync(path.join(SITE_FILES, "images", path.basename(image)));
  return {
    before: before.pins.filter((pin) => pin.image).length,
    moved: moved.length,
    failed,
    onSite: getIds(rest.filter(isOnSite)),
    broken: getIds(rest.filter((pin) => !isOnSite(pin))),
  };
}

// Nothing here is lost in the move, but a person has to look at it.
function findOddities({ valds, users, pins }) {
  const lists = {
    "Catches without an owner": pins.filter((pin) => !pin.userId),
    "Catches outside every vald, seen only by their owner": pins.filter(
      (pin) => !pin.valdId && pin.userId,
    ),
    "Catches with neither owner nor vald, seen by nobody": pins.filter(
      (pin) => !pin.valdId && !pin.userId,
    ),
    "Catches not published, which go to the approval queue": pins.filter(
      (pin) => pin.valdId && !pin.published,
    ),
    "Catches without a position": pins.filter(
      (pin) => !pin.latitude || !pin.longitude,
    ),
    "Catches without a date": pins.filter((pin) => !pin.date),
    "Catches without a species": pins.filter((pin) => !pin.speciesId),
    "Users outside every vald who have catches in one": users.filter(
      (user) =>
        !user.valdId && pins.some((pin) => pin.userId === user.id && pin.valdId),
    ),
    "Users outside every vald, who get no membership": users.filter(
      (user) => !user.valdId,
    ),
    "Users without a password, who cannot log in": users.filter(
      (user) => !user.password,
    ),
    "Users without an e-mail address, who cannot reset a password":
      users.filter((user) => !user.email?.trim()),
    "Valds without an admin": valds.filter(
      (vald) => !users.some((u) => u.valdId === vald.id && u.role === "admin"),
    ),
  };
  return Object.entries(lists)
    .filter(([, rows]) => rows.length > 0)
    .map(([title, rows]) => ({ title, ids: getIds(rows) }));
}

function getTotals({ valds, users, pins }) {
  const sites = new Map(valds.map((vald) => [vald.id, vald.site]));
  return {
    catches: pins.length,
    users: users.length,
    "catches by vald": countBy(pins, (pin) => sites.get(pin.valdId) ?? "none"),
    "catches published": countBy(pins, (pin) => (pin.published ? "yes" : "no")),
    "catches by year": countBy(pins, ({ date }) =>
      date ? new Date(date).getFullYear() : "none",
    ),
    "catches by species id": countBy(pins, (pin) => pin.speciesId ?? "none"),
    "catches with a known owner": pins.filter((pin) => pin.userId).length,
    "users by role": countBy(users, (user) => user.role ?? "none"),
  };
}

function showReport({ before, after, photos, added, oddities, problems }, log) {
  log("\nBefore and after:");
  for (const [name, value] of Object.entries(before)) {
    const text = JSON.stringify(value);
    const same = isSame(value, after[name]);
    log(`  ${name}: ${text}${same ? ", the same" : ` -> ${JSON.stringify(after[name])}`}`);
  }
  log(
    `  photos: ${photos.before} catches with a photo, ${photos.moved} moved, ` +
      `${photos.onSite.length} are files on the site, ` +
      `${photos.failed.length + photos.broken.length} without a working photo`,
  );
  if (photos.broken.length > 0) {
    log(`    no photo to move for catches ${photos.broken.join(", ")}`);
  }
  if (added.length > 0) {
    log(`  old accounts: ${added.length} made ordinary members`);
  }
  log("\nTo look at:");
  oddities.forEach(({ title, ids }) =>
    log(`  ${title}: ${ids.length} (${ids.join(", ")})`),
  );
  if (oddities.length === 0) log("  nothing");
  log(problems.length > 0 ? "\nPROBLEMS:" : "\nNo problems found.");
  problems.forEach((problem) => log(`  ${problem}`));
}

async function practiseMove({
  directory,
  target,
  oldAccountsTo,
  photoDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "fiskeapp-photos-")),
  log = console.log,
}) {
  const config = getDatabaseConfig();
  if (!directory || !/^\w+_practice$/.test(target ?? "")) {
    throw new Error("Give the backup folder and a database name ending in _practice.");
  }
  if (!LOCAL_HOSTS.includes(config.host)) {
    throw new Error("DB_HOST must be this computer, 127.0.0.1.");
  }
  const server = await mysql.createConnection({ ...config, database: undefined });
  await server.query("CREATE DATABASE IF NOT EXISTS ??", [target]);
  await server.end();
  await restore({ directory, target, log });

  // From here on, everything in this process uses the copy.
  process.env.DB = target;
  const connection = await mysql.createConnection(getDatabaseConfig());
  const problems = [];
  try {
    const before = await readTables(connection);
    await migrate({ log });
    // Running the copying again, as after an interruption, must add nothing.
    for (const name of ["0004-copy-valds-and-members", "0008-copy-vald-catches"]) {
      const note = await require(`../migrations/${name}`).up(connection);
      if (/copied [1-9]|and [1-9]/.test(note)) {
        problems.push(`${name} ${note} the second time`);
      }
    }
    const photos = await practisePhotos({
      directory,
      photoDirectory,
      before,
      problems,
    });
    const after = await readTables(connection);
    compareRows(before, after, problems);
    await compareCopies(connection, before, problems);
    await compareAudience(before, problems);
    await compareLogins(before, problems);
    const added = oldAccountsTo
      ? await practiseOldAccounts(connection, oldAccountsTo, before, problems)
      : [];

    const report = {
      before: getTotals(before),
      after: getTotals(after),
      photos,
      added,
      oddities: findOddities(before),
      problems,
    };
    showReport(report, log);
    log(
      `\nDelete the copy when you are done: the database ${target} and the folder ${photoDirectory}`,
    );
    return report;
  } finally {
    await connection.end();
  }
}

if (require.main === module) {
  const [directory, target, oldAccountsTo] = process.argv.slice(2);
  practiseMove({ directory, target, oldAccountsTo })
    .then(({ problems }) => {
      if (problems.length > 0) process.exitCode = 1;
    })
    .catch((error) => {
      console.error("The practice move failed:", error.message);
      process.exitCode = 1;
    })
    .finally(() => process.env.DB && require("../db").sequelize.close());
}

module.exports = { practiseMove };
