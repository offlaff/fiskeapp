// A space is a group or a vald. ("groups" is a reserved word in MySQL 8.)
// Only hashes of login, invitation and e-mail tokens are stored.
// IF NOT EXISTS lets this run again if it was stopped halfway.
const TABLES = [
  `CREATE TABLE IF NOT EXISTS spaces (
    id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    type ENUM('group', 'vald') NOT NULL,
    name VARCHAR(255) NOT NULL,
    slug VARCHAR(255) NOT NULL,
    joinPolicy ENUM('invite', 'request', 'open') NOT NULL,
    status ENUM('active', 'closed') NOT NULL DEFAULT 'active',
    createdAt DATETIME NOT NULL,
    updatedAt DATETIME NOT NULL,
    valdId INT,
    UNIQUE KEY slug (slug),
    UNIQUE KEY valdId (valdId),
    FOREIGN KEY (valdId) REFERENCES valds (id)
      ON DELETE RESTRICT ON UPDATE CASCADE
  )`,
  `CREATE TABLE IF NOT EXISTS memberships (
    id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    role ENUM('member', 'moderator', 'admin', 'owner') NOT NULL DEFAULT 'member',
    status ENUM('waiting', 'active', 'left', 'removed') NOT NULL DEFAULT 'active',
    createdAt DATETIME NOT NULL,
    updatedAt DATETIME NOT NULL,
    spaceId INT NOT NULL,
    userId INT NOT NULL,
    UNIQUE KEY memberships_space_user (spaceId, userId),
    KEY userId (userId),
    FOREIGN KEY (spaceId) REFERENCES spaces (id)
      ON DELETE CASCADE ON UPDATE CASCADE,
    FOREIGN KEY (userId) REFERENCES users (id)
      ON DELETE CASCADE ON UPDATE CASCADE
  )`,
  `CREATE TABLE IF NOT EXISTS invitations (
    id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    tokenHash CHAR(64) NOT NULL,
    maxUses INT NOT NULL,
    useCount INT NOT NULL DEFAULT 0,
    expiresAt DATETIME NOT NULL,
    revokedAt DATETIME,
    createdAt DATETIME NOT NULL,
    updatedAt DATETIME NOT NULL,
    spaceId INT NOT NULL,
    createdById INT,
    UNIQUE KEY tokenHash (tokenHash),
    KEY spaceId (spaceId),
    KEY createdById (createdById),
    FOREIGN KEY (spaceId) REFERENCES spaces (id)
      ON DELETE CASCADE ON UPDATE CASCADE,
    FOREIGN KEY (createdById) REFERENCES users (id)
      ON DELETE SET NULL ON UPDATE CASCADE
  )`,
  `CREATE TABLE IF NOT EXISTS sessions (
    id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    tokenHash CHAR(64) NOT NULL,
    expiresAt DATETIME NOT NULL,
    createdAt DATETIME NOT NULL,
    updatedAt DATETIME NOT NULL,
    userId INT NOT NULL,
    UNIQUE KEY tokenHash (tokenHash),
    KEY userId (userId),
    FOREIGN KEY (userId) REFERENCES users (id)
      ON DELETE CASCADE ON UPDATE CASCADE
  )`,
  `CREATE TABLE IF NOT EXISTS account_tokens (
    id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    purpose ENUM('verify_email', 'reset_password') NOT NULL,
    tokenHash CHAR(64) NOT NULL,
    expiresAt DATETIME NOT NULL,
    createdAt DATETIME NOT NULL,
    updatedAt DATETIME NOT NULL,
    userId INT NOT NULL,
    UNIQUE KEY tokenHash (tokenHash),
    KEY userId (userId),
    FOREIGN KEY (userId) REFERENCES users (id)
      ON DELETE CASCADE ON UPDATE CASCADE
  )`,
  `CREATE TABLE IF NOT EXISTS audit_log (
    id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    action VARCHAR(255) NOT NULL,
    details JSON,
    createdAt DATETIME NOT NULL,
    spaceId INT,
    actorId INT,
    targetUserId INT,
    KEY spaceId (spaceId),
    KEY actorId (actorId),
    KEY targetUserId (targetUserId),
    FOREIGN KEY (spaceId) REFERENCES spaces (id)
      ON DELETE CASCADE ON UPDATE CASCADE,
    FOREIGN KEY (actorId) REFERENCES users (id)
      ON DELETE SET NULL ON UPDATE CASCADE,
    FOREIGN KEY (targetUserId) REFERENCES users (id)
      ON DELETE SET NULL ON UPDATE CASCADE
  )`,
];

module.exports = {
  async up(connection) {
    for (const createTable of TABLES) {
      await connection.query(createTable);
    }
  },
};
