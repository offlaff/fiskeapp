// Photos of deleted accounts that are still to be removed from storage. A row
// is added together with the deletion and goes away when the photo is gone, so
// a photo service that is down cannot make the app forget one.
module.exports = {
  async up(connection) {
    await connection.query(
      `CREATE TABLE IF NOT EXISTS photo_removals (
        id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
        source VARCHAR(255) NOT NULL,
        createdAt DATETIME NOT NULL,
        updatedAt DATETIME NOT NULL
      )`,
    );
  },
};
