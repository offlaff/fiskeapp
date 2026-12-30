// A vald's own fishing rules, and which species can be registered there. A
// species that a vald has added itself is not common, so it does not turn up
// in every other group and vald. A space without rows in space_species uses
// the common ones.
async function addColumn(connection, table, name, definition) {
  const [columns] = await connection.query("SHOW COLUMNS FROM ?? LIKE ?", [
    table,
    name,
  ]);
  if (columns.length === 0) {
    await connection.query(
      `ALTER TABLE ${table} ADD COLUMN ${name} ${definition}`,
    );
  }
}

module.exports = {
  async up(connection) {
    await addColumn(connection, "spaces", "rules", "TEXT AFTER area");
    await addColumn(
      connection,
      "species",
      "isCommon",
      "TINYINT(1) NOT NULL DEFAULT 1 AFTER name",
    );
    await connection.query(
      `CREATE TABLE IF NOT EXISTS space_species (
        id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
        createdAt DATETIME NOT NULL,
        updatedAt DATETIME NOT NULL,
        spaceId INT NOT NULL,
        speciesId INT NOT NULL,
        UNIQUE KEY space_species_space_species (spaceId, speciesId),
        KEY speciesId (speciesId),
        FOREIGN KEY (spaceId) REFERENCES spaces (id)
          ON DELETE CASCADE ON UPDATE CASCADE,
        FOREIGN KEY (speciesId) REFERENCES species (id)
          ON DELETE CASCADE ON UPDATE CASCADE
      )`,
    );
  },
};
