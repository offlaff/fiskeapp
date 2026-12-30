// Runs the files in migrations/ that this database has not run yet, in order
// of file name.
//
//   npm run db:status    lists what is waiting, changes nothing
//   npm run db:migrate   runs it
//
// A migration exports up(connection), where connection is a mysql2 promise
// connection. MySQL cannot undo a half-finished table change, so keep each
// migration small, and never edit one that has run in production.
require("dotenv").config({ quiet: true });
const fs = require("fs");
const path = require("path");
const mysql = require("mysql2/promise");
const { getDatabaseConfig } = require("../config/database");

const DIRECTORY = path.join(__dirname, "../migrations");
const LOCK_SECONDS = 30;

function getMigrationNames() {
  return fs
    .readdirSync(DIRECTORY)
    .filter((file) => /^\d{4}-.+\.js$/.test(file))
    .sort();
}

async function getApplied(connection) {
  const [tables] = await connection.query(
    "SHOW TABLES LIKE 'schema\\_migrations'",
  );
  if (tables.length === 0) {
    return [];
  }
  const [rows] = await connection.query(
    "SELECT name FROM schema_migrations ORDER BY name",
  );
  return rows.map((row) => row.name);
}

async function showStatus(connection, names, log) {
  const applied = await getApplied(connection);
  for (const name of names) {
    const done = applied.includes(name);
    log(`${done ? "Done" : "Waiting"}: ${name}`);
    if (!done) {
      await require(path.join(DIRECTORY, name)).check?.(connection);
    }
  }
}

async function runMigrations(connection, names, log) {
  const [[{ locked }]] = await connection.query(
    "SELECT GET_LOCK(CONCAT('migrate.', MD5(DATABASE())), ?) AS locked",
    [LOCK_SECONDS],
  );
  if (locked !== 1) {
    throw new Error("Another migration is running. Try again when it is done.");
  }

  const applied = await getApplied(connection);
  await connection.query(
    `CREATE TABLE IF NOT EXISTS schema_migrations (
      name VARCHAR(255) NOT NULL PRIMARY KEY,
      appliedAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`,
  );
  const waiting = names.filter((name) => !applied.includes(name));
  for (const name of waiting) {
    try {
      const note = await require(path.join(DIRECTORY, name)).up(connection);
      await connection.query("INSERT INTO schema_migrations (name) VALUES (?)", [
        name,
      ]);
      log(`Ran ${name}${note ? `: ${note}` : ""}`);
    } catch (error) {
      throw new Error(`${name}: ${error.message}`, { cause: error });
    }
  }
  if (waiting.length === 0) {
    log("The database is up to date.");
  }
}

async function migrate({ statusOnly = false, log = console.log } = {}) {
  const connection = await mysql.createConnection(getDatabaseConfig());
  try {
    const names = getMigrationNames();
    if (statusOnly) {
      await showStatus(connection, names, log);
    } else {
      await runMigrations(connection, names, log);
    }
  } finally {
    // Closing the connection also releases the lock.
    await connection.end();
  }
}

if (require.main === module) {
  migrate({ statusOnly: process.argv.includes("--status") }).catch((error) => {
    console.error("Migration failed:", error.message);
    process.exitCode = 1;
  });
}

module.exports = { migrate };
