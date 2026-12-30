const Sequelize = require("sequelize");
const fs = require("fs");
const path = require("path");
const { getDatabaseConfig } = require("./config/database");
const basename = path.basename(__filename);

const { host, port, user, password, database, ...dialectOptions } =
  getDatabaseConfig();
const sequelize = new Sequelize(database, user, password, {
  host,
  port,
  dialect: "mysql",
  // The default prints every query, with names, e-mail addresses and positions.
  logging: false,
  dialectOptions,
});

const db = {};
const directory = path.join(__dirname, "models");

fs.readdirSync(directory)
  .filter((file) => {
    return (
      file.indexOf(".") !== 0 && file !== basename && file.slice(-3) === ".js"
    );
  })
  .forEach((file) => {
    const model = require(path.join(directory, file))(sequelize, Sequelize);
    db[model.name] = model;
  });

Object.keys(db).forEach((modelName) => {
  if (db[modelName].associate) {
    db[modelName].associate(db);
  }
});

db.sequelize = sequelize;

module.exports = db;
