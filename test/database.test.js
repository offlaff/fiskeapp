// Migrations, backup and restore, against throwaway databases.
const assert = require("node:assert/strict");
const { execFile, spawn } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { after, before, beforeEach, test } = require("node:test");
const { promisify } = require("node:util");
const {
  PASSWORD,
  connect,
  emptyDatabase,
  readSchema,
} = require("./helpers");
const db = require("../db");
const { getDatabaseConfig } = require("../config/database");
const { backup, retryPhotos } = require("../scripts/backup");
const { migrate } = require("../scripts/migrate");
const { restore } = require("../scripts/restore");
const { seed } = require("../scripts/seed-test-data");

const ROOT = path.join(__dirname, "..");
const TARGET = process.env.TEST_DB.replace(/_test$/, "_restore_test");
const PHOTO = "https://res.cloudinary.com/test/image/upload/v1/image_1.jpg";
const quiet = { log: () => {} };
const realFetch = global.fetch;
let connection;
let folder;

before(async () => {
  connection = await connect();
  folder = fs.mkdtempSync(path.join(os.tmpdir(), "fiskeapp-backup-"));
  await connection.query("DROP DATABASE IF EXISTS ??", [TARGET]);
  await connection.query("CREATE DATABASE ??", [TARGET]);
});

beforeEach(() => emptyDatabase(connection));

after(async () => {
  global.fetch = realFetch;
  await connection.query("DROP DATABASE IF EXISTS ??", [TARGET]);
  await connection.end();
  await db.sequelize.close();
  fs.rmSync(folder, { recursive: true, force: true });
});

test("the migrations create the tables the models describe", async () => {
  await db.sequelize.sync();
  const fromModels = await readSchema(connection);
  await emptyDatabase(connection);
  await migrate(quiet);
  await connection.query("DROP TABLE schema_migrations");
  assert.deepEqual(await readSchema(connection), fromModels);
});

test("an existing database keeps its tables and data", async () => {
  await db.sequelize.sync();
  await seed({ password: PASSWORD });
  const schema = await readSchema(connection);
  const pins = await db.pins.count();

  const messages = [];
  await migrate({ log: (message) => messages.push(message) });
  await migrate({ log: (message) => messages.push(message) });
  assert.match(messages[0], /left unchanged/);
  assert.match(messages.at(-1), /up to date/);

  assert.equal(await db.pins.count(), pins);
  await connection.query("DROP TABLE schema_migrations");
  assert.deepEqual(await readSchema(connection), schema);
});

test("valds and users from before memberships are copied", async () => {
  await require("../migrations/0001-baseline").up(connection);
  await connection.query(
    `INSERT INTO valds (id, name, river, site, createdAt, updatedAt)
    VALUES (1, 'A', 'x', 'a', NOW(), NOW()), (2, 'B', 'x', 'b', NOW(), NOW())`,
  );
  await connection.query(
    `INSERT INTO users (id, username, role, valdId, createdAt, updatedAt)
    VALUES (1, 'admin', 'admin', 1, NOW(), NOW()),
      (2, 'user', 'user', 1, NOW(), NOW()),
      (3, 'other', NULL, 2, NOW(), NOW()),
      (4, 'nowhere', 'admin', NULL, NOW(), NOW())`,
  );
  const [users] = await connection.query("SELECT * FROM users");
  await migrate(quiet);
  // Running the copy again, as after an interruption, adds nothing.
  await require("../migrations/0002-account-status").up(connection);
  await require("../migrations/0003-account-tables").up(connection);
  const note = await require("../migrations/0004-copy-valds-and-members").up(
    connection,
  );
  assert.equal(note, "copied 0 valds and 0 members");

  const [members] = await connection.query(
    `SELECT userId, slug, type, joinPolicy, role, memberships.status
    FROM memberships JOIN spaces ON spaces.id = spaceId ORDER BY userId`,
  );
  assert.deepEqual(
    members.map((row) => Object.values(row).join(" ")),
    [
      "1 a vald open admin active",
      "2 a vald open member active",
      "3 b vald open member active",
    ],
  );
  const [after] = await connection.query("SELECT * FROM users");
  assert.deepEqual(
    after,
    users.map((user) => ({ ...user, emailVerifiedAt: null,
      status: "active",
      handlesReports: 0,
    })),
  );
});

test("a vald's catches keep their audience, approval and position", async () => {
  await require("../migrations/0001-baseline").up(connection);
  await connection.query(
    `INSERT INTO valds (id, name, river, site, createdAt, updatedAt)
    VALUES (1, 'A', 'x', 'a', NOW(), NOW())`,
  );
  await connection.query(
    `INSERT INTO pins
      (id, name, latitude, longitude, published, valdId, createdAt, updatedAt)
    VALUES (1, 'shown', 59.48, 6.25, 1, 1, NOW(), NOW()),
      (2, 'waiting', 59.48, 6.25, 0, 1, NOW(), NOW()),
      (3, 'unknown', NULL, NULL, NULL, 1, NOW(), NOW()),
      (4, 'nowhere', 59.48, 6.25, 1, NULL, NOW(), NOW())`,
  );
  const [pins] = await connection.query("SELECT * FROM pins");
  const area = {
    SOUTHWEST_LAT: "59.47",
    SOUTHWEST_LNG: "6.23",
    NORTHEAST_LAT: "59.49",
    NORTHEAST_LNG: "6.27",
  };
  Object.assign(process.env, area);
  try {
    await migrate(quiet);
  } finally {
    Object.keys(area).forEach((name) => delete process.env[name]);
  }
  const copy = require("../migrations/0008-copy-vald-catches");
  assert.match(await copy.up(connection), /copied 0 catches/);

  const [shares] = await connection.query(
    "SELECT pinId, status, location FROM catch_shares ORDER BY pinId",
  );
  assert.deepEqual(
    shares.map((row) => Object.values(row).join(" ")),
    ["1 approved exact", "2 waiting exact", "3 waiting exact"],
  );
  const [[space]] = await connection.query("SELECT * FROM spaces");
  assert.equal(space.needsApproval, 1);
  assert.equal(space.publicCatches, 1);
  assert.deepEqual(space.area, {
    southwest: [59.47, 6.23],
    northeast: [59.49, 6.27],
  });
  const [after] = await connection.query("SELECT * FROM pins");
  assert.deepEqual(
    after,
    pins.map((pin) => ({ ...pin, sex: null,
      origin: null,
      released: null,
      submissionId: null,
      moderation: "visible",
      moderationNote: null,
    })),
  );
});

test("a database that does not match is refused, and not marked as done", async () => {
  await db.sequelize.sync();
  await connection.query("ALTER TABLE pins DROP COLUMN baitInfo");
  await assert.rejects(migrate(quiet), /Missing: pins\.baitInfo/);
  await assert.rejects(
    migrate({ ...quiet, statusOnly: true }),
    /Missing: pins\.baitInfo/,
  );
  const [rows] = await connection.query("SELECT * FROM schema_migrations");
  assert.equal(rows.length, 0);
});

test("checking the status changes nothing", async () => {
  await migrate({ ...quiet, statusOnly: true });
  const [tables] = await connection.query("SHOW TABLES");
  assert.equal(tables.length, 0);
});

test("two migrations at the same time run each file once", async () => {
  await Promise.all([migrate(quiet), migrate(quiet)]);
  const [rows] = await connection.query("SELECT * FROM schema_migrations");
  assert.equal(rows.length, fs.readdirSync(`${ROOT}/migrations`).length);
});

test("starting the app twice leaves the tables unchanged", async () => {
  await migrate(quiet);
  const schema = await readSchema(connection);
  for (const port of [41731, 41732]) {
    const app = spawn(process.execPath, ["bin/www"], {
      cwd: ROOT,
      env: { ...process.env, PORT: String(port) },
      stdio: "ignore",
    });
    try {
      let response;
      for (let i = 0; i < 100 && !response?.ok; i++) {
        await new Promise((resolve) => setTimeout(resolve, 100));
        response = await realFetch(`http://127.0.0.1:${port}/healthz`).catch(
          () => undefined,
        );
      }
      assert.equal(response?.status, 200);
    } finally {
      app.kill();
    }
  }
  assert.deepEqual(await readSchema(connection), schema);
});

test("a backup can be restored with every row and photo", async () => {
  await migrate(quiet);
  await seed({ password: PASSWORD });
  await db.pins.update({ image: PHOTO }, { where: { id: [1, 2] } });
  await db.pins.update({ image: "/images/old.jpg" }, { where: { id: 3 } });
  await db.catchPhotos.create({ pinId: 4, storageId: "catches/one" });
  global.fetch = async (url) => {
    // The protected photo is fetched with a signed address.
    assert.match(String(url), /image_1|authenticated\/s--.*catches\/one/);
    return new Response("photo bytes");
  };

  const { directory, rows, photos } = await backup({
    ...quiet,
    parent: folder,
  });
  assert.equal(rows.pins, 8);
  assert.equal(photos.length, 3);
  const saved = photos.find((photo) => photo.image === PHOTO);
  assert.equal(
    fs.readFileSync(path.join(directory, "photos", saved.file), "utf8"),
    "photo bytes",
  );
  assert.match(
    photos.find((photo) => photo.image === "/images/old.jpg").status,
    /not a web address/,
  );
  assert.equal(fs.statSync(directory).mode & 0o077, 0);

  // The real commands, run the way docs/BACKUP.md says.
  const run = (target) =>
    promisify(execFile)(
      process.execPath,
      ["scripts/restore.js", directory, target],
      { cwd: ROOT },
    );
  await assert.rejects(run(process.env.TEST_DB), /database the app uses/);
  await run(TARGET);
  await assert.rejects(run(TARGET), /already has tables/);

  const restored = await connect(TARGET);
  try {
    assert.deepEqual(await readSchema(restored), await readSchema(connection));
    for (const table of [
      "valds",
      "species",
      "users",
      "pins",
      "spaces",
      "memberships",
      "catch_shares",
      "catch_photos",
    ]) {
      const [before] = await connection.query("SELECT * FROM ??", [table]);
      const [afterwards] = await restored.query("SELECT * FROM ??", [table]);
      assert.deepEqual(afterwards, before);
    }
  } finally {
    await restored.end();
  }

  fs.appendFileSync(path.join(directory, "database.sql.gz"), "x");
  await assert.rejects(
    restore({ ...quiet, directory, target: "unused" }),
    /damaged/,
  );
});

test("missing photos can be fetched later, without the saved ones", async () => {
  await migrate(quiet);
  await seed({ password: PASSWORD });
  const second = PHOTO.replace("image_1", "image_2");
  await db.pins.update({ image: PHOTO }, { where: { id: 1 } });
  await db.pins.update({ image: second }, { where: { id: 2 } });
  const options = { ...quiet, retryDelay: 1 };
  let calls = [];
  let isDown = true;
  global.fetch = async (url) => {
    calls.push(String(url));
    if (isDown && String(url) === second) throw new Error("timeout");
    return new Response(`photo ${url}`);
  };

  const { directory, missing } = await backup({ ...options, parent: folder });
  assert.deepEqual(
    missing.map((photo) => photo.image),
    [second],
  );
  assert.equal(calls.filter((url) => url === second).length, 3);

  calls = [];
  isDown = false;
  const retried = await retryPhotos({ ...options, directory });
  assert.deepEqual(retried.missing, []);
  assert.deepEqual(calls, [second]);
  const { photos, rows } = JSON.parse(
    fs.readFileSync(path.join(directory, "backup.json"), "utf8"),
  );
  assert.equal(rows.pins, 8);
  for (const photo of photos) {
    assert.equal(
      fs.readFileSync(path.join(directory, "photos", photo.file), "utf8"),
      `photo ${photo.image}`,
    );
  }
});

test("staging refuses a database that is not named staging", () => {
  const env = { APP_ENV: "staging", DB: "fiskeapp" };
  assert.throws(() => getDatabaseConfig(env), /staging/);
  assert.equal(
    getDatabaseConfig({ ...env, DB: "fiskeapp_staging" }).database,
    "fiskeapp_staging",
  );
});
