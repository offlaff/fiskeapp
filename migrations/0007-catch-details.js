// released: whether the fish was let go, null when nobody has said.
// submissionId: chosen by the phone, so sending a form twice saves one catch.
module.exports = {
  async up(connection) {
    const [columns] = await connection.query(
      "SHOW COLUMNS FROM pins LIKE 'submissionId'",
    );
    if (columns.length > 0) {
      return "the columns already exist";
    }
    await connection.query(
      `ALTER TABLE pins
        ADD COLUMN released TINYINT(1) AFTER image,
        ADD COLUMN submissionId CHAR(32) AFTER released,
        ADD UNIQUE KEY pins_submission (submissionId, userId)`,
    );
  },
};
