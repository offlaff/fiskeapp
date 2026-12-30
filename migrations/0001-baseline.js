// The tables as the app used them before migrations were introduced.
// An empty database gets them created. A database that already has them is
// checked and left exactly as it is.
const TABLES = {
  valds: `CREATE TABLE valds (
    id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(255) NOT NULL,
    river VARCHAR(255) NOT NULL,
    site VARCHAR(255) NOT NULL,
    createdAt DATETIME NOT NULL,
    updatedAt DATETIME NOT NULL,
    UNIQUE KEY site (site)
  )`,
  species: `CREATE TABLE species (
    id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(255) NOT NULL,
    createdAt DATETIME NOT NULL,
    updatedAt DATETIME NOT NULL,
    UNIQUE KEY name (name)
  )`,
  users: `CREATE TABLE users (
    id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    fullName VARCHAR(255),
    username VARCHAR(255),
    email VARCHAR(255),
    password VARCHAR(255),
    phone VARCHAR(255),
    role ENUM('admin', 'user'),
    createdAt DATETIME NOT NULL,
    updatedAt DATETIME NOT NULL,
    valdId INT,
    UNIQUE KEY username (username),
    UNIQUE KEY email (email),
    KEY valdId (valdId),
    FOREIGN KEY (valdId) REFERENCES valds (id)
      ON DELETE SET NULL ON UPDATE CASCADE
  )`,
  pins: `CREATE TABLE pins (
    id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    latitude DOUBLE,
    longitude DOUBLE,
    length DOUBLE,
    weight DOUBLE,
    bait ENUM('wobbler', 'sluk', 'flue'),
    name VARCHAR(255),
    date DATE,
    published TINYINT(1),
    baitInfo VARCHAR(255),
    image VARCHAR(255),
    userId INT,
    speciesId INT,
    createdAt DATETIME NOT NULL,
    updatedAt DATETIME NOT NULL,
    valdId INT,
    KEY userId (userId),
    KEY speciesId (speciesId),
    KEY valdId (valdId),
    FOREIGN KEY (userId) REFERENCES users (id)
      ON DELETE SET NULL ON UPDATE CASCADE,
    FOREIGN KEY (speciesId) REFERENCES species (id)
      ON DELETE SET NULL ON UPDATE CASCADE,
    FOREIGN KEY (valdId) REFERENCES valds (id)
      ON DELETE SET NULL ON UPDATE CASCADE
  )`,
};

function getExpectedColumns(createTable) {
  return [...createTable.matchAll(/^ {4}([a-z]\w*) [A-Z]/gm)].map(
    (match) => match[1],
  );
}

// Throws if the database has only some of the tables or columns.
async function check(connection) {
  const [rows] = await connection.query(
    `SELECT TABLE_NAME AS tableName, COLUMN_NAME AS columnName
    FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE()`,
  );
  const found = new Set(rows.map((row) => row.tableName));
  const names = Object.keys(TABLES);
  if (!names.some((name) => found.has(name))) {
    return { exists: false };
  }

  const columns = new Set(
    rows.map((row) => `${row.tableName}.${row.columnName}`),
  );
  const missing = names.flatMap((name) =>
    found.has(name)
      ? getExpectedColumns(TABLES[name])
          .map((column) => `${name}.${column}`)
          .filter((column) => !columns.has(column))
      : [name],
  );
  if (missing.length > 0) {
    throw new Error(
      `The existing database does not match the app. Missing: ${missing.join(", ")}`,
    );
  }
  return { exists: true };
}

async function up(connection) {
  const { exists } = await check(connection);
  if (exists) {
    return "the tables already exist and were left unchanged";
  }
  for (const createTable of Object.values(TABLES)) {
    await connection.query(createTable);
  }
}

module.exports = { check, up };
