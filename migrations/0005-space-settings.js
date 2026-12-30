// Settings for catches in a group or a vald, and the vald's fishing area. The
// defaults are those of a group: visible to members at once, never public.
module.exports = {
  async up(connection) {
    const [columns] = await connection.query(
      "SHOW COLUMNS FROM spaces LIKE 'needsApproval'",
    );
    if (columns.length > 0) {
      return "the columns already exist";
    }
    await connection.query(
      `ALTER TABLE spaces
        ADD COLUMN needsApproval TINYINT(1) NOT NULL DEFAULT 0 AFTER status,
        ADD COLUMN publicCatches TINYINT(1) NOT NULL DEFAULT 0
          AFTER needsApproval,
        ADD COLUMN area JSON AFTER publicCatches`,
    );
  },
};
