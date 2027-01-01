// A day when somebody fished in a vald without catching anything. userId is
// missing when it was sent without an account.
module.exports = (sequelize, DataTypes) => {
  const emptyDays = sequelize.define(
    "emptyDays",
    {
      name: DataTypes.STRING(100), // Missing when the account is deleted.
      date: { type: DataTypes.DATEONLY, allowNull: false },
      // Chosen by the phone, so sending twice saves one day.
      submissionId: DataTypes.CHAR(32),
    },
    {
      tableName: "empty_days",
      indexes: [
        {
          name: "empty_days_submission",
          unique: true,
          fields: ["spaceId", "submissionId"],
        },
        {
          name: "empty_days_person",
          unique: true,
          fields: ["spaceId", "userId", "date"],
        },
        { name: "empty_days_date", fields: ["spaceId", "date"] },
      ],
    },
  );

  emptyDays.associate = function (models) {
    emptyDays.belongsTo(models.spaces, {
      foreignKey: { name: "spaceId", allowNull: false },
      onDelete: "CASCADE",
    });
    emptyDays.belongsTo(models.users, {
      foreignKey: { name: "userId", allowNull: true },
      onDelete: "SET NULL",
    });
  };

  return emptyDays;
};
