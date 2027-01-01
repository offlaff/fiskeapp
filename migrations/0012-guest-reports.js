// What a vald needs to know about a catch: sex, and whether the fish was wild,
// marked or farmed (null when nobody has said). And days when somebody fished
// without catching anything. The previous version ignores all of it, and shows
// the new bait as it is stored.
const COLUMNS = [
  ["sex", "ENUM('male', 'female') AFTER image"],
  ["origin", "ENUM('wild', 'marked', 'farmed') AFTER sex"],
];

module.exports = {
  async up(connection) {
    for (const [name, definition] of COLUMNS) {
      const [found] = await connection.query("SHOW COLUMNS FROM pins LIKE ?", [
        name,
      ]);
      if (found.length === 0) {
        await connection.query(
          `ALTER TABLE pins ADD COLUMN ${name} ${definition}`,
        );
      }
    }
    // Last in the list, so the stored values keep their numbers.
    await connection.query(
      "ALTER TABLE pins MODIFY bait ENUM('wobbler', 'sluk', 'flue', 'mark')",
    );
    await connection.query(
      `CREATE TABLE IF NOT EXISTS empty_days (
        id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
        name VARCHAR(100),
        date DATE NOT NULL,
        submissionId CHAR(32),
        createdAt DATETIME NOT NULL,
        updatedAt DATETIME NOT NULL,
        spaceId INT NOT NULL,
        userId INT,
        UNIQUE KEY empty_days_submission (spaceId, submissionId),
        UNIQUE KEY empty_days_person (spaceId, userId, date),
        KEY empty_days_date (spaceId, date),
        KEY userId (userId),
        FOREIGN KEY (spaceId) REFERENCES spaces (id)
          ON DELETE CASCADE ON UPDATE CASCADE,
        FOREIGN KEY (userId) REFERENCES users (id)
          ON DELETE SET NULL ON UPDATE CASCADE
      )`,
    );
  },
};
