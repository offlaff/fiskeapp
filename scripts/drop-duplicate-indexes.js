// Lists, and with --apply removes, the duplicate indexes that earlier versions
// of the app added on every start. One index per set of columns is kept.
//
//   npm run db:duplicate-indexes              lists only, changes nothing
//   npm run db:duplicate-indexes -- --apply   removes the duplicates
//
// Back up the database before using --apply.
require("dotenv").config({ quiet: true });
const { QueryTypes } = require("sequelize");
const db = require("../db");

async function getIndexes() {
  const rows = await db.sequelize.query(
    `SELECT TABLE_NAME AS tableName, INDEX_NAME AS indexName,
      NON_UNIQUE AS nonUnique, INDEX_TYPE AS indexType,
      COLUMN_NAME AS columnName, SUB_PART AS subPart
    FROM information_schema.STATISTICS
    WHERE TABLE_SCHEMA = DATABASE() AND INDEX_NAME <> 'PRIMARY'
    ORDER BY TABLE_NAME, INDEX_NAME, SEQ_IN_INDEX`,
    { type: QueryTypes.SELECT },
  );

  const indexes = new Map();
  for (const row of rows) {
    const key = JSON.stringify([row.tableName, row.indexName]);
    if (!indexes.has(key)) {
      indexes.set(key, { ...row, columns: [] });
    }
    indexes.get(key).columns.push([row.columnName, row.subPart]);
  }
  return [...indexes.values()];
}

function findDuplicates(indexes) {
  const groups = new Map();
  for (const index of indexes) {
    const key = JSON.stringify([
      index.tableName,
      Number(index.nonUnique),
      index.indexType,
      index.columns,
    ]);
    groups.set(key, [...(groups.get(key) || []), index]);
  }

  // The original index has the shortest name: "email", then "email_2", ...
  return [...groups.values()].flatMap((group) =>
    group
      .sort(
        (a, b) =>
          a.indexName.length - b.indexName.length ||
          a.indexName.localeCompare(b.indexName),
      )
      .slice(1),
  );
}

async function main() {
  const apply = process.argv.includes("--apply");
  const indexes = await getIndexes();
  const duplicates = findDuplicates(indexes);
  const queryInterface = db.sequelize.getQueryInterface();

  console.log(`${indexes.length} indexes, ${duplicates.length} duplicates.`);
  for (const { tableName, indexName } of duplicates) {
    if (apply) {
      await queryInterface.removeIndex(tableName, indexName);
    }
    console.log(`${apply ? "Removed" : "Duplicate"}: ${tableName}.${indexName}`);
  }
  if (!apply && duplicates.length > 0) {
    console.log("Nothing was changed. Run again with --apply to remove them.");
  }
}

main()
  .catch((err) => {
    console.error("Index cleanup failed:", err.message);
    process.exitCode = 1;
  })
  .finally(() => db.sequelize.close());
