// Whether an account's e-mail address is verified, and whether the account may
// be used. Existing accounts stay active and count as not verified.
module.exports = {
  async up(connection) {
    const [columns] = await connection.query(
      "SHOW COLUMNS FROM users LIKE 'emailVerifiedAt'",
    );
    if (columns.length > 0) {
      return "the columns already exist";
    }
    await connection.query(
      `ALTER TABLE users
        ADD COLUMN emailVerifiedAt DATETIME AFTER role,
        ADD COLUMN status ENUM('active', 'suspended') NOT NULL DEFAULT 'active'
          AFTER emailVerifiedAt`,
    );
  },
};
