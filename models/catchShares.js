// Where a catch is shown, whether it is approved there, and whether its
// position is. A catch without a share is visible only to its owner.
module.exports = (sequelize, DataTypes) => {
  const catchShares = sequelize.define(
    "catchShares",
    {
      status: {
        type: DataTypes.ENUM("waiting", "approved", "returned", "rejected"),
        allowNull: false,
      },
      location: { type: DataTypes.ENUM("exact", "hidden"), allowNull: false },
      // Goes up at every edit, so nobody approves something they have not seen.
      revision: {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 1,
      },
      reviewNote: DataTypes.STRING(500),
    },
    {
      tableName: "catch_shares",
      indexes: [
        {
          name: "catch_shares_pin_space",
          unique: true,
          fields: ["pinId", "spaceId"],
        },
        { name: "catch_shares_space_status", fields: ["spaceId", "status"] },
      ],
    },
  );

  catchShares.associate = function (models) {
    catchShares.belongsTo(models.pins, {
      foreignKey: { name: "pinId", allowNull: false },
      onDelete: "CASCADE",
    });
    catchShares.belongsTo(models.spaces, {
      foreignKey: { name: "spaceId", allowNull: false },
      onDelete: "CASCADE",
    });
  };

  return catchShares;
};
