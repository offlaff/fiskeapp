// Gives every vald the settings it has today, and every catch in a vald a
// share with the same audience, approval and exact position as today. Rows that
// already exist are left as they are.
function getAreaFromSettings(env = process.env) {
  const read = (corner) =>
    [`${corner}_LAT`, `${corner}_LNG`].map((name) => parseFloat(env[name]));
  const area = { southwest: read("SOUTHWEST"), northeast: read("NORTHEAST") };
  return [...area.southwest, ...area.northeast].every(Number.isFinite)
    ? area
    : null;
}

module.exports = {
  async up(connection) {
    await connection.query(
      `UPDATE spaces SET needsApproval = 1, publicCatches = 1
      WHERE type = 'vald'`,
    );
    const area = getAreaFromSettings();
    if (area) {
      await connection.query(
        "UPDATE spaces SET area = ? WHERE type = 'vald' AND area IS NULL",
        [JSON.stringify(area)],
      );
    }
    const [shares] = await connection.query(
      `INSERT INTO catch_shares
        (pinId, spaceId, status, location, createdAt, updatedAt)
      SELECT pins.id, spaces.id, IF(pins.published, 'approved', 'waiting'),
        'exact', pins.createdAt, NOW()
      FROM pins
      JOIN spaces ON spaces.valdId = pins.valdId
      LEFT JOIN catch_shares ON catch_shares.pinId = pins.id
      WHERE catch_shares.id IS NULL`,
    );
    return `copied ${shares.affectedRows} catches${area ? "" : ", without a map area"}`;
  },
};
