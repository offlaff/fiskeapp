// Saves the database and every catch photo to a new folder. It only reads from
// the database. Needs the mysqldump program, see docs/BACKUP.md.
//
//   npm run db:backup                     saves next to the project folder
//   npm run db:backup -- /path/to/folder  saves somewhere else
//   npm run db:photos -- /path/to/backup  tries again for photos that are
//                                         missing from an earlier backup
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
const { getPrivateUrl } = require("../services/photoService");

const PHOTO_HOST = "res.cloudinary.com";
const PHOTO_ATTEMPTS = 3;
const PHOTO_TIMEOUT = 2 * 60 * 1000;
const PHOTOS_AT_ONCE = 3;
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

async function savePhoto(image, directory, retryDelay) {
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
  const id = crypto.createHash("sha256").update(image).digest("hex");
  const file = `${id.slice(0, 16)}${path.extname(url.pathname)}`;

  let status;
  for (let attempt = 1; attempt <= PHOTO_ATTEMPTS; attempt++) {
    try {
      const response = await fetch(url, {
        signal: AbortSignal.timeout(PHOTO_TIMEOUT),
      });
      if (response.ok) {
        await fs.promises.writeFile(
          path.join(directory, file),
          Buffer.from(await response.arrayBuffer()),
        );
        return { image, status: "saved", file };
      }
      status = `failed with ${response.status}`;
      if (response.status === 404) break;
    } catch (error) {
      status = `failed: ${error.cause?.code || error.message}`;
    }
    if (attempt < PHOTO_ATTEMPTS) {
      await new Promise((resolve) => setTimeout(resolve, retryDelay * attempt));
    }
  }
  return { image, status };
}

async function savePhotos(images, directory, { log, retryDelay = 2000 }) {
  const photos = [];
  for (let i = 0; i < images.length; i += PHOTOS_AT_ONCE) {
    const batch = images.slice(i, i + PHOTOS_AT_ONCE);
    photos.push(
      ...(await Promise.all(
        batch.map((image) => savePhoto(image, directory, retryDelay)),
      )),
    );
    log(`Photos: ${photos.length} of ${images.length} tried`);
  }
  return photos;
}

async function getImages(connection) {
  const [rows] = await connection.query(
    `SELECT DISTINCT BINARY image AS image FROM pins
    WHERE image IS NOT NULL AND image <> ''`,
  );
  // The live site has no such table before its first release with migrations.
  const [tables] = await connection.query("SHOW TABLES LIKE 'catch\\_photos'");
  const [protectedPhotos] =
    tables.length > 0
      ? await connection.query("SELECT storageId FROM catch_photos ORDER BY id")
      : [[]];
  return [
    ...rows.map((row) => row.image.toString()),
    // Signed with the secret in CLOUDINARY_URL. The address does not expire.
    ...protectedPhotos.map((row) => getPrivateUrl(row.storageId)),
  ];
}

function reportPhotos(photos, log) {
  const missing = photos.filter((photo) => photo.status !== "saved");
  log(`Photos: ${photos.length - missing.length} of ${photos.length} saved`);
  missing.forEach((photo) => log(`  ${photo.image}: ${photo.status}`));
  return missing;
}

function writeManifest(directory, manifest) {
  // Renaming keeps the old file whole if this is interrupted.
  const file = path.join(directory, "backup.json");
  fs.writeFileSync(`${file}.new`, JSON.stringify(manifest, null, 2), {
    mode: 0o600,
  });
  fs.renameSync(`${file}.new`, file);
}

// Tries again for the photos an earlier backup is missing. It uses the
// addresses in backup.json, so it needs no database.
async function retryPhotos({ directory, log = console.log, retryDelay }) {
  if (!directory) {
    throw new Error("Give the backup folder.");
  }
  const manifest = JSON.parse(
    fs.readFileSync(path.join(directory, "backup.json"), "utf8"),
  );
  const images = manifest.photos
    .filter((photo) => photo.status !== "saved")
    .map((photo) => photo.image);
  const results = new Map(
    (
      await savePhotos(images, path.join(directory, "photos"), {
        log,
        retryDelay,
      })
    ).map((photo) => [photo.image, photo]),
  );
  manifest.photos = manifest.photos.map(
    (photo) => results.get(photo.image) || photo,
  );
  writeManifest(directory, manifest);
  return { missing: reportPhotos(manifest.photos, log) };
}

async function backup({
  parent = DEFAULT_PARENT,
  log = console.log,
  retryDelay,
} = {}) {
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
    const photoDirectory = path.join(directory, "photos");
    fs.mkdirSync(photoDirectory, { mode: 0o700 });
    const photos = await savePhotos(
      await getImages(connection),
      photoDirectory,
      { log, retryDelay },
    );

    // Written last, so a folder without it is an unfinished backup.
    writeManifest(directory, {
      createdAt,
      database: config.database,
      sha256: await hashFile(file),
      rows,
      photos,
    });

    log(`Saved ${directory}`);
    log(`Rows: ${JSON.stringify(rows)}`);
    return { directory, rows, photos, missing: reportPhotos(photos, log) };
  } finally {
    await connection.end();
  }
}

if (require.main === module) {
  const [first, second] = process.argv.slice(2);
  const work =
    first === "--photos"
      ? retryPhotos({ directory: second })
      : backup({ parent: first });
  work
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

module.exports = { backup, countRows, hashFile, retryPhotos };
