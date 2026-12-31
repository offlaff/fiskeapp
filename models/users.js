const { DataTypes } = require("sequelize");

module.exports = (sequelize, DataTypes) => {
  const users = sequelize.define(
    "users",
    {
      fullName: DataTypes.STRING,
      username: {
        type: DataTypes.STRING,
        unique: true,
      },

      email: {
        type: DataTypes.STRING,
        unique: true,
      },
      password: DataTypes.STRING,
      phone: DataTypes.STRING,
      // From before memberships. Kept up to date for the previous version of
      // the app, never used to decide access. See services/spaceService.js.
      role: DataTypes.ENUM("admin", "user"),
      emailVerifiedAt: DataTypes.DATE,
      status: {
        type: DataTypes.ENUM("active", "suspended"),
        allowNull: false,
        defaultValue: "active",
      },
      // Sees and decides reports in every group and vald. Has nothing to do
      // with roles. Set with scripts/report-handlers.js.
      handlesReports: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: false,
      },
    },
    { timestamps: true }
  );
  users.associate = function (models) {
    users.hasMany(models.pins, {
      foreignKey: {
        name: "userId",
        allowNull: true,
      },
      onDelete: "SET NULL",
      onUpdate: "CASCADE",
    });
    users.belongsTo(models.vald, { foreignKey: "valdId" });
  };
  return users;
};
