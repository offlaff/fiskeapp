// Two people who no longer see each other's catches, because one of them has
// blocked the other. label is the name the blocker saw at the time. It may
// differ from the name on the account, which members of a vald do not see.
module.exports = (sequelize, DataTypes) => {
  const userBlocks = sequelize.define(
    "userBlocks",
    { label: DataTypes.STRING },
    {
      tableName: "user_blocks",
      indexes: [
        {
          name: "user_blocks_pair",
          unique: true,
          fields: ["blockerId", "blockedId"],
        },
      ],
    },
  );

  userBlocks.associate = function (models) {
    for (const name of ["blocker", "blocked"]) {
      userBlocks.belongsTo(models.users, {
        as: name,
        foreignKey: { name: `${name}Id`, allowNull: false },
        onDelete: "CASCADE",
      });
    }
  };

  return userBlocks;
};
