// Reports about catches, photos, people, groups and valds, and who has blocked
// whom. Reports outlive the accounts and catches they are about, without
// pointing at them. The previous version ignores the new columns.
async function addColumns(connection, table, columns) {
  for (const [name, definition] of columns) {
    const [found] = await connection.query("SHOW COLUMNS FROM ?? LIKE ?", [
      table,
      name,
    ]);
    if (found.length === 0) {
      await connection.query(
        `ALTER TABLE ${table} ADD COLUMN ${name} ${definition}`,
      );
    }
  }
}

module.exports = {
  async up(connection) {
    await addColumns(connection, "users", [
      ["handlesReports", "TINYINT(1) NOT NULL DEFAULT 0 AFTER status"],
    ]);
    await addColumns(connection, "pins", [
      [
        "moderation",
        `ENUM('visible', 'photo_hidden', 'hidden') NOT NULL DEFAULT 'visible'
          AFTER submissionId`,
      ],
      ["moderationNote", "VARCHAR(500) AFTER moderation"],
    ]);
    await connection.query(
      `CREATE TABLE IF NOT EXISTS reports (
        id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
        about ENUM('catch', 'photo', 'user', 'space') NOT NULL,
        category ENUM('spam', 'image', 'sexual', 'violence', 'harassment',
          'privacy', 'fake', 'copyright', 'illegal', 'misconduct', 'other')
          NOT NULL,
        explanation VARCHAR(1000),
        revision INT,
        photoId INT,
        decision ENUM('dismissed', 'handled', 'photo_hidden', 'hidden',
          'suspended'),
        resolvedAt DATETIME,
        createdAt DATETIME NOT NULL,
        updatedAt DATETIME NOT NULL,
        reporterId INT,
        reportedUserId INT,
        resolvedById INT,
        pinId INT,
        spaceId INT,
        KEY reports_resolved (resolvedAt),
        KEY reporterId (reporterId),
        KEY reportedUserId (reportedUserId),
        KEY resolvedById (resolvedById),
        KEY pinId (pinId),
        KEY spaceId (spaceId),
        FOREIGN KEY (reporterId) REFERENCES users (id)
          ON DELETE SET NULL ON UPDATE CASCADE,
        FOREIGN KEY (reportedUserId) REFERENCES users (id)
          ON DELETE SET NULL ON UPDATE CASCADE,
        FOREIGN KEY (resolvedById) REFERENCES users (id)
          ON DELETE SET NULL ON UPDATE CASCADE,
        FOREIGN KEY (pinId) REFERENCES pins (id)
          ON DELETE SET NULL ON UPDATE CASCADE,
        FOREIGN KEY (spaceId) REFERENCES spaces (id)
          ON DELETE SET NULL ON UPDATE CASCADE
      )`,
    );
    await connection.query(
      `CREATE TABLE IF NOT EXISTS user_blocks (
        id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
        label VARCHAR(255),
        createdAt DATETIME NOT NULL,
        updatedAt DATETIME NOT NULL,
        blockerId INT NOT NULL,
        blockedId INT NOT NULL,
        UNIQUE KEY user_blocks_pair (blockerId, blockedId),
        KEY blockedId (blockedId),
        FOREIGN KEY (blockerId) REFERENCES users (id)
          ON DELETE CASCADE ON UPDATE CASCADE,
        FOREIGN KEY (blockedId) REFERENCES users (id)
          ON DELETE CASCADE ON UPDATE CASCADE
      )`,
    );
  },
};
