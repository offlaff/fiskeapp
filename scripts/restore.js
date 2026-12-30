// Restores a backup into an empty database and compares the number of rows.
//
//   npm run db:restore -- /path/to/backup name_of_empty_database
//
// It uses the server and login from the usual settings, but refuses the
// database the app is using and any database that already has tables. To
// recover the site, restore to a new database and then point DB at it.
require("dotenv").config({ quiet: true });
const { spawn } = require("child_process");
const fs = require("fs");
const path = require("path");
const { pipeline } = require("stream/promises");
const { createGunzip } = require("zlib");
const mysql = require("mysql2/promise");
const { getDatabaseConfig } = require("../config/database");
const { countRows, hashFile } = require("./backup");

async function loadDump(config, file) {
  const client = spawn(
    process.env.MYSQL_CLIENT || "mysql",
    [
      "--protocol=TCP",
      `--host=${config.host}`,
      `--port=${config.port}`,
      `--user=${config.user}`,
      "--default-character-set=utf8mb4",
      config.database,
    ],
    {
      env: { ...process.env, MYSQL_PWD: config.password },
      stdio: ["pipe", "inherit", "inherit"],
    },
  );
  const finished = new Promise((resolve, reject) => {
    client.once("error", (error) =>
      reject(
        error.code === "ENOENT"
          ? new Error("mysql is not installed. See docs/BACKUP.md.")
          : error,
      ),
    );
    client.once("close", (code) =>
      code === 0
        ? resolve()
        : reject(new Error(`mysql stopped with code ${code}.`)),
    );
  });
  await Promise.all([
    finished,
    pipeline(fs.createReadStream(file), createGunzip(), client.stdin),
  ]);
}

async function restore({ directory, target, log = console.log }) {
  if (!directory || !target) {
    throw new Error("Give the backup folder and the name of an empty database.");
  }
  const current = getDatabaseConfig();
  if (target.toLowerCase() === String(current.database).toLowerCase()) {
    throw new Error(`${target} is the database the app uses.`);
  }

  const manifest = JSON.parse(
    fs.readFileSync(path.join(directory, "backup.json"), "utf8"),
  );
  const file = path.join(directory, "database.sql.gz");
  if ((await hashFile(file)) !== manifest.sha256) {
    throw new Error("The backup file is damaged or has been changed.");
  }

  const config = { ...current, database: target };
  const connection = await mysql.createConnection(config);
  try {
    if (Object.keys(await countRows(connection)).length > 0) {
      throw new Error(`${target} already has tables. Use an empty database.`);
    }
    await loadDump(config, file);
    const rows = await countRows(connection);
    if (JSON.stringify(rows) !== JSON.stringify(manifest.rows)) {
      throw new Error(
        `The rows differ. Backup: ${JSON.stringify(manifest.rows)}. Restored: ${JSON.stringify(rows)}.`,
      );
    }
    log(`Restored to ${target}. All rows are there: ${JSON.stringify(rows)}`);
    return rows;
  } finally {
    await connection.end();
  }
}

if (require.main === module) {
  const [directory, target] = process.argv.slice(2);
  restore({ directory, target }).catch((error) => {
    console.error("Restore failed:", error.message);
    process.exitCode = 1;
  });
}

module.exports = { restore };
