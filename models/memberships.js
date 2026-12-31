// One person's role in one space.
module.exports = (sequelize, DataTypes) => {
  const memberships = sequelize.define(
    "memberships",
    {
      role: {
        type: DataTypes.ENUM("member", "moderator", "admin", "owner"),
        allowNull: false,
        defaultValue: "member",
      },
      status: {
        type: DataTypes.ENUM("waiting", "active", "left", "removed"),
        allowNull: false,
        defaultValue: "active",
      },
    },
    {
      indexes: [
        {
          name: "memberships_space_user",
          unique: true,
          fields: ["spaceId", "userId"],
        },
      ],
    },
  );

  memberships.associate = function (models) {
    memberships.belongsTo(models.spaces, {
      foreignKey: { name: "spaceId", allowNull: false },
      onDelete: "CASCADE",
    });
    memberships.belongsTo(models.users, {
      foreignKey: { name: "userId", allowNull: false },
      onDelete: "CASCADE",
    });
  };

  return memberships;
};
