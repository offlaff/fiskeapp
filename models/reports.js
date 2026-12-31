// What someone has reported, and what was decided. Nobody but the server ever
// learns who reported: reporterId must not leave services/reportService.js.
module.exports = (sequelize, DataTypes) => {
  const reports = sequelize.define(
    "reports",
    {
      about: {
        type: DataTypes.ENUM("catch", "photo", "user", "space"),
        allowNull: false,
      },
      category: {
        type: DataTypes.ENUM(
          "spam",
          "image",
          "sexual",
          "violence",
          "harassment",
          "privacy",
          "fake",
          "copyright",
          "illegal",
          "misconduct",
          "other",
        ),
        allowNull: false,
      },
      explanation: DataTypes.STRING(1000),
      // What the catch was like when it was reported, so that a later change
      // can be seen. A photo from before catch_photos has number 0.
      revision: DataTypes.INTEGER,
      photoId: DataTypes.INTEGER,
      // Open until resolvedAt is set.
      decision: DataTypes.ENUM(
        "dismissed",
        "handled",
        "photo_hidden",
        "hidden",
        "suspended",
      ),
      resolvedAt: DataTypes.DATE,
    },
    { indexes: [{ name: "reports_resolved", fields: ["resolvedAt"] }] },
  );

  reports.associate = function (models) {
    for (const name of ["reporter", "reportedUser", "resolvedBy"]) {
      reports.belongsTo(models.users, {
        as: name,
        foreignKey: `${name}Id`,
        onDelete: "SET NULL",
      });
    }
    reports.belongsTo(models.pins, {
      foreignKey: "pinId",
      onDelete: "SET NULL",
    });
    reports.belongsTo(models.spaces, {
      foreignKey: "spaceId",
      onDelete: "SET NULL",
    });
  };

  return reports;
};
