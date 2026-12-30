// Saves the database and every catch photo to a new folder. It only reads from
// the database. Needs the mysqldump program, see docs/BACKUP.md.
//
//   npm run db:backup                     saves next to the project folder
//   npm run db:backup -- /path/to/folder  saves somewhere else
//
// The backup holds names, e-mail addresses, password hashes and exact
// positions, so it is kept outside the project folder and never committed.
require("dotenv").config({ quiet: true });
const { spawn } = require("child_process");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { pipeline } = require("stream/promises");
const { createGzip } = require("zlib");
const mysql = require("mysql2/promise");
const { getDatabaseConfig } = require("../config/database");

const PHOTO_HOST = "res.cloudinary.com";
const DEFAULT_PARENT = path.join(__dirname, "../../fiskeapp-backups");

async function countRows(connection) {
  const [tables] = await connection.query(
    `SELECT TABLE_NAME AS name FROM information_schema.TABLES
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_TYPE = 'BASE TABLE'
    ORDER BY TABLE_NAME`,
  );
  const counts = {};
  for (const { name } of tables) {
    const [[{ total }]] = await connection.query(
      "SELECT COUNT(*) AS total FROM ??",
      [name],
    );
    counts[name] = Number(total);
  }
  return counts;
}

async function hashFile(file) {
  const hash = crypto.createHash("sha256");
  await pipeline(fs.createReadStream(file), hash);
  return hash.digest("hex");
}

async function dumpDatabase(config, file) {
  const dump = spawn(
    process.env.MYSQLDUMP || "mysqldump",
    [
      "--protocol=TCP",
      `--host=${config.host}`,
      `--port=${config.port}`,
      `--user=${config.user}`,
      "--single-transaction",
      "--no-tablespaces",
      "--set-gtid-purged=OFF",
      "--column-statistics=0",
      "--default-character-set=utf8mb4",
      config.database,
    ],
    {
      env: { ...process.env, MYSQL_PWD: config.password },
      stdio: ["ignore", "pipe", "inherit"],
    },
  );
  const finished = new Promise((resolve, reject) => {
    dump.once("error", (error) =>
      reject(
        error.code === "ENOENT"
          ? new Error("mysqldump is not installed. See docs/BACKUP.md.")
          : error,
      ),
    );
    dump.once("close", (code) =>
      code === 0
        ? resolve()
        : reject(new Error(`mysqldump stopped with code ${code}.`)),
    );
  });
  await Promise.all([
    finished,
    pipeline(dump.stdout, createGzip(), fs.createWriteStream(file)),
  ]);
}

async function savePhoto(image, directory) {
  let url;
  try {
    url = new URL(image);
  } catch {
    return { image, status: "not a web address" };
  }
  if (url.hostname !== PHOTO_HOST) {
    return { image, status: `not on ${PHOTO_HOST}` };
  }
  url.protocol = "https:";
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(30000) });
    if (!response.ok) {
      return { image, status: `failed with ${response.status}` };
    }
    const id = crypto.createHash("sha256").update(image).digest("hex");
    const file = `${id.slice(0, 16)}${path.extname(url.pathname)}`;
    await fs.promises.writeFile(
      path.join(directory, file),
      Buffer.from(await response.arrayBuffer()),
    );
    return { image, status: "saved", file };
  } catch (error) {
    return { image, status: `failed: ${error.message}` };
  }
}

async function savePhotos(connection, directory) {
  const [rows] = await connection.query(
    `SELECT DISTINCT BINARY image AS image FROM pins
    WHERE image IS NOT NULL AND image <> ''`,
  );
  const images = rows.map((row) => row.image.toString());
  fs.mkdirSync(directory, { mode: 0o700 });
  const photos = [];
  for (let i = 0; i < images.length; i += 5) {
    const batch = images.slice(i, i + 5);
    photos.push(
      ...(await Promise.all(batch.map((image) => savePhoto(image, directory)))),
    );
  }
  return photos;
}

async function backup({ parent = DEFAULT_PARENT, log = console.log } = {}) {
  const config = getDatabaseConfig();
  const createdAt = new Date().toISOString();
  const directory = path.join(
    path.resolve(parent),
    `${config.database}-${createdAt.replace(/[:.]/g, "-")}`,
  );
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });

  const connection = await mysql.createConnection(config);
  try {
    const file = path.join(directory, "database.sql.gz");
    const rows = await countRows(connection);
    await dumpDatabase(config, file);
    if (JSON.stringify(await countRows(connection)) !== JSON.stringify(rows)) {
      throw new Error("Someone saved data during the backup. Run it again.");
    }
    const photos = await savePhotos(connection, path.join(directory, "photos"));

    // Written last, so a folder without it is an unfinished backup.
    fs.writeFileSync(
      path.join(directory, "backup.json"),
      JSON.stringify(
        {
          createdAt,
          database: config.database,
          sha256: await hashFile(file),
          rows,
          photos,
        },
        null,
        2,
      ),
      { mode: 0o600 },
    );

    const missing = photos.filter((photo) => photo.status !== "saved");
    log(`Saved ${directory}`);
    log(`Rows: ${JSON.stringify(rows)}`);
    log(`Photos: ${photos.length - missing.length} of ${photos.length} saved`);
    missing.forEach((photo) => log(`  ${photo.image}: ${photo.status}`));
    return { directory, rows, photos, missing };
  } finally {
    await connection.end();
  }
}

if (require.main === module) {
  backup({ parent: process.argv[2] })
    .then(({ missing }) => {
      if (missing.length > 0) {
        console.error("The database is saved, but some photos are not.");
        process.exitCode = 1;
      }
    })
    .catch((error) => {
      console.error("Backup failed:", error.message);
      process.exitCode = 1;
    });
}

module.exports = { backup, countRows, hashFile };
