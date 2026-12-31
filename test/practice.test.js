// The practice move, run as a command against throwaway databases.
const assert = require("node:assert/strict");
const { execFile } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { after, before, test } = require("node:test");
const { connect, createImage, emptyDatabase } = require("./helpers");
const { backup } = require("../scripts/backup");

const ROOT = path.join(__dirname, "..");
const TARGET = process.env.TEST_DB.replace(/_test$/, "_test_practice");
const PHOTO = "https://res.cloudinary.com/test/image/upload/v1";
const quiet = { log: () => {}, retryDelay: 0 };
const realFetch = global.fetch;
let connection;
let folder;

// Two valds as the version before migrations stored them, with the gaps that
// old data has.
async function addOldData() {
  await require("../migrations/0001-baseline").up(connection);
  await connection.query(
    `INSERT INTO valds (id, name, river, site, createdAt, updatedAt)
    VALUES (1, 'A', 'x', 'a', NOW(), NOW()), (2, 'B', 'y', 'b', NOW(), NOW())`,
  );
  await connection.query(
    "INSERT INTO species (id, name, createdAt, updatedAt) VALUES (1, 'Laks', NOW(), NOW())",
  );
  await connection.query(
    `INSERT INTO users
      (id, username, email, password, role, valdId, createdAt, updatedAt)
    VALUES (1, 'admin', 'a@example.com', 'x', 'admin', 1, NOW(), NOW()),
      (2, 'user ', 'b@example.com', 'x', 'user', 1, NOW(), NOW()),
      (3, 'other', NULL, 'x', NULL, 2, NOW(), NOW()),
      (4, 'nowhere', 'd@example.com', 'x', 'admin', NULL, NOW(), NOW())`,
  );
  await connection.query(
    `INSERT INTO pins
      (id, name, latitude, longitude, date, published, image, userId, speciesId,
        valdId, createdAt, updatedAt)
    VALUES
      (1, 'Secretname', 59.48, 6.25, '2025-07-01', 1, '${PHOTO}/1.jpg', 2, 1, 1, NOW(), NOW()),
      (2, 'Secretname', 59.48, 6.25, '2026-07-01', 0, '${PHOTO}/2.jpg', 2, 1, 1, NOW(), NOW()),
      (3, 'Secretname', NULL, NULL, NULL, NULL, 'gone.jpg', NULL, NULL, 1, NOW(), NOW()),
      (4, 'Secretname', 59.48, 6.25, '2026-07-01', 1, '${PHOTO}/1.jpg', 3, 1, 2, NOW(), NOW()),
      (5, 'Secretname', 59.48, 6.25, '2026-07-01', 1, NULL, 4, 1, NULL, NOW(), NOW()),
      (6, 'Secretname', 59.48, 6.25, '2026-07-01', 1, NULL, 4, 1, 1, NOW(), NOW())`,
  );
}

async function takeBackup(isMissing = () => false) {
  const image = await createImage();
  global.fetch = async (url) =>
    isMissing(String(url))
      ? new Response("", { status: 404 })
      : new Response(image);
  try {
    return (await backup({ ...quiet, parent: folder })).directory;
  } finally {
    global.fetch = realFetch;
  }
}

function practise(directory, { target = TARGET, env = {}, args = [] } = {}) {
  return new Promise((resolve) => {
    execFile(
      process.execPath,
      ["scripts/practice-move.js", directory, target, ...args],
      // The photos go to a folder in here, which is deleted afterwards.
      { cwd: ROOT, env: { ...process.env, TMPDIR: folder, ...env } },
      (error, stdout, stderr) =>
        resolve({ code: error?.code ?? 0, output: stdout + stderr }),
    );
  });
}

const dropTarget = () => connection.query("DROP DATABASE IF EXISTS ??", [TARGET]);

before(async () => {
  connection = await connect();
  folder = fs.mkdtempSync(path.join(os.tmpdir(), "fiskeapp-practice-"));
  await dropTarget();
  await emptyDatabase(connection);
  await addOldData();
});

after(async () => {
  await dropTarget();
  await emptyDatabase(connection);
  await connection.end();
  fs.rmSync(folder, { recursive: true, force: true });
});

test("a practice move keeps everything, and lists what to look at", async () => {
  const directory = await takeBackup();
  const { code, output } = await practise(directory);
  assert.equal(code, 0, output);
  assert.match(output, /No problems found/);
  assert.match(output, /catches: 6, the same/);
  assert.match(output, /users: 4, the same/);
  assert.match(output, /4 catches with a photo, 3 moved, 0 are files/);
  assert.match(output, /no photo to move for catches 3/);
  assert.match(output, /without an owner: 1 \(3\)/);
  assert.match(output, /outside every vald, seen only by their owner: 1 \(5\)/);
  assert.match(output, /approval queue: 2 \(2, 3\)/);
  assert.match(output, /Users outside every vald who have catches in one: 1 \(4\)/);
  assert.match(output, /Valds without an admin: 1 \(2\)/);
  assert.doesNotMatch(output, /Secretname|example\.com|59\.48/);

  // The original is as it was.
  const [tables] = await connection.query("SHOW TABLES");
  assert.equal(tables.length, 4);

  const second = await practise(directory);
  assert.equal(second.code, 1);
  assert.match(second.output, /already has tables/);
  await dropTarget();
});

test("a photo missing from the backup is reported as a problem", async () => {
  const directory = await takeBackup((url) => url.endsWith("/2.jpg"));
  const { code, output } = await practise(directory);
  assert.equal(code, 1);
  assert.match(output, /PROBLEMS:\s+Catch 2: the photo was not moved/);
  await dropTarget();
});

test("old accounts become members of the vald, and newer ones do not", async () => {
  const directory = await takeBackup();
  const { code, output } = await practise(directory, { args: ["a"] });
  assert.equal(code, 0, output);
  assert.match(output, /old accounts: 1 made ordinary members/);

  // Someone who registers in the new app chooses for themselves.
  const copy = await connect(TARGET);
  try {
    await copy.query(
      `INSERT INTO users (id, username, createdAt, updatedAt)
      VALUES (9, 'new', UTC_TIMESTAMP() + INTERVAL 1 MINUTE, UTC_TIMESTAMP())`,
    );
    await new Promise((resolve, reject) => {
      execFile(
        process.execPath,
        ["scripts/setup-vald.js", "--slug", "a", "--add-old-accounts"],
        { cwd: ROOT, env: { ...process.env, DB: TARGET } },
        (error) => (error ? reject(error) : resolve()),
      );
    });
    const [rows] = await copy.query(
      `SELECT userId, memberships.role, users.role AS oldRole, users.valdId
      FROM memberships JOIN users ON users.id = userId WHERE userId IN (4, 9)`,
    );
    assert.deepEqual(
      rows.map((row) => Object.values(row).join(" ")),
      ["4 member user 1"],
    );
  } finally {
    await copy.end();
  }
  await dropTarget();
});

test("it refuses other database names and other servers", async () => {
  const named = await practise("unused", { target: process.env.TEST_DB });
  assert.match(named.output, /ending in _practice/);
  const remote = await practise("unused", {
    env: { DB_HOST: "db.example.com" },
  });
  assert.match(remote.output, /must be this computer/);
});
