// Load this first in a test file. It points the app at the throwaway database
// in TEST_DB. Tests delete that database's tables, see the README.
const { once } = require("node:events");
const mysql = require("mysql2/promise");

if (!/_test$/.test(process.env.TEST_DB || "")) {
  throw new Error("Set TEST_DB to a throwaway database ending in _test");
}
process.env.DB = process.env.TEST_DB;
process.env.JWT_SECRET = "test-secret";
process.env.CLOUDINARY_URL = "cloudinary://key:secret@test";

const { getDatabaseConfig } = require("../config/database");

const PASSWORD = "synthetic-password";

function connect(database = process.env.TEST_DB) {
  return mysql.createConnection({ ...getDatabaseConfig(), database });
}

async function emptyDatabase(connection) {
  const [tables] = await connection.query("SHOW TABLES");
  await connection.query("SET FOREIGN_KEY_CHECKS = 0");
  for (const row of tables) {
    await connection.query("DROP TABLE ??", [Object.values(row)[0]]);
  }
  await connection.query("SET FOREIGN_KEY_CHECKS = 1");
}

// Everything about the tables that matters, in a form that can be compared.
// Foreign keys are compared without their generated names.
async function readSchema(connection) {
  const [columns] = await connection.query(
    `SELECT TABLE_NAME, COLUMN_NAME, COLUMN_TYPE, IS_NULLABLE, COLUMN_DEFAULT,
      EXTRA, COLLATION_NAME
    FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() ORDER BY TABLE_NAME, ORDINAL_POSITION`,
  );
  const [indexes] = await connection.query(
    `SELECT TABLE_NAME, INDEX_NAME, NON_UNIQUE, SEQ_IN_INDEX, COLUMN_NAME
    FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE()
    ORDER BY TABLE_NAME, INDEX_NAME, SEQ_IN_INDEX`,
  );
  const [foreignKeys] = await connection.query(
    `SELECT k.TABLE_NAME, k.COLUMN_NAME, k.REFERENCED_TABLE_NAME,
      k.REFERENCED_COLUMN_NAME, r.UPDATE_RULE, r.DELETE_RULE
    FROM information_schema.KEY_COLUMN_USAGE k
    JOIN information_schema.REFERENTIAL_CONSTRAINTS r
      ON r.CONSTRAINT_SCHEMA = k.CONSTRAINT_SCHEMA
      AND r.CONSTRAINT_NAME = k.CONSTRAINT_NAME
    WHERE k.TABLE_SCHEMA = DATABASE()
    ORDER BY k.TABLE_NAME, k.COLUMN_NAME`,
  );
  return { columns, indexes, foreignKeys };
}

// Migrates an empty database, adds the test data and starts the app.
async function startApp() {
  const connection = await connect();
  await emptyDatabase(connection);
  await connection.end();
  await require("../scripts/migrate").migrate({ log: () => {} });
  await require("../scripts/seed-test-data").seed({ password: PASSWORD });

  const db = require("../db");
  const server = require("../app").listen(0);
  await once(server, "listening");
  return {
    db,
    base: `http://127.0.0.1:${server.address().port}`,
    async stop() {
      server.close();
      await db.sequelize.close();
    },
  };
}

// Stands in for the photo service, so no test contacts the real one.
function usePhotoStore() {
  const store = {
    photos: new Map(),
    isDown: false,
    async save(storageId, buffer) {
      if (store.isDown) throw new Error("down");
      store.photos.set(storageId, buffer);
    },
    async read(storageId) {
      return store.photos.get(storageId);
    },
    async remove(storageId) {
      store.photos.delete(storageId);
    },
  };
  require("../services/photoService").setPhotoStore(store);
  return store;
}

// A photo that says where it was taken, as phones do.
function createImage(format = "jpeg", { width = 40, height = 30 } = {}) {
  return require("sharp")({
    create: { width, height, channels: 3, background: "#4a7" },
  })
    .withExif({
      IFD0: { Make: "Testphone" },
      IFD3: { GPSLatitudeRef: "N", GPSLatitude: "59/1 28/1 0/1" },
    })
    .toFormat(format)
    .toBuffer();
}

module.exports = {
  PASSWORD,
  connect,
  createImage,
  emptyDatabase,
  readSchema,
  startApp,
  usePhotoStore,
};
