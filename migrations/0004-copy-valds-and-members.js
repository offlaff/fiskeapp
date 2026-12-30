// Gives every vald a space with the same address, and every user a membership
// in their vald. An admin becomes admin, never owner: scripts/setup-vald.js
// names the owner. Rows that already exist are left as they are.
module.exports = {
  async up(connection) {
    const [spaces] = await connection.query(
      `INSERT INTO spaces
        (type, name, slug, joinPolicy, valdId, createdAt, updatedAt)
      SELECT 'vald', valds.name, valds.site, 'open', valds.id,
        valds.createdAt, NOW()
      FROM valds
      LEFT JOIN spaces ON spaces.valdId = valds.id
      WHERE spaces.id IS NULL`,
    );
    const [members] = await connection.query(
      `INSERT INTO memberships
        (spaceId, userId, role, status, createdAt, updatedAt)
      SELECT spaces.id, users.id, IF(users.role = 'admin', 'admin', 'member'),
        'active', users.createdAt, NOW()
      FROM users
      JOIN spaces ON spaces.valdId = users.valdId
      LEFT JOIN memberships ON memberships.spaceId = spaces.id
        AND memberships.userId = users.id
      WHERE memberships.id IS NULL`,
    );
    return `copied ${spaces.affectedRows} valds and ${members.affectedRows} members`;
  },
};
