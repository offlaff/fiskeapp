// Where a catch is shown, and its photo. A catch without a row in catch_shares
// is visible only to the person who registered it.
const TABLES = [
  `CREATE TABLE IF NOT EXISTS catch_shares (
    id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    status ENUM('waiting', 'approved', 'returned', 'rejected') NOT NULL,
    location ENUM('exact', 'hidden') NOT NULL,
    revision INT NOT NULL DEFAULT 1,
    reviewNote VARCHAR(500),
    createdAt DATETIME NOT NULL,
    updatedAt DATETIME NOT NULL,
    pinId INT NOT NULL,
    spaceId INT NOT NULL,
    UNIQUE KEY catch_shares_pin_space (pinId, spaceId),
    KEY catch_shares_space_status (spaceId, status),
    FOREIGN KEY (pinId) REFERENCES pins (id)
      ON DELETE CASCADE ON UPDATE CASCADE,
    FOREIGN KEY (spaceId) REFERENCES spaces (id)
      ON DELETE CASCADE ON UPDATE CASCADE
  )`,
  `CREATE TABLE IF NOT EXISTS catch_photos (
    id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    storageId VARCHAR(255) NOT NULL,
    createdAt DATETIME NOT NULL,
    updatedAt DATETIME NOT NULL,
    pinId INT NOT NULL,
    UNIQUE KEY storageId (storageId),
    KEY pinId (pinId),
    FOREIGN KEY (pinId) REFERENCES pins (id)
      ON DELETE CASCADE ON UPDATE CASCADE
  )`,
];

module.exports = {
  async up(connection) {
    for (const createTable of TABLES) {
      await connection.query(createTable);
    }
  },
};
