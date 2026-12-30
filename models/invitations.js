module.exports = (sequelize, DataTypes) => {
  const invitations = sequelize.define("invitations", {
    tokenHash: { type: DataTypes.CHAR(64), allowNull: false, unique: true },
    maxUses: { type: DataTypes.INTEGER, allowNull: false },
    useCount: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    expiresAt: { type: DataTypes.DATE, allowNull: false },
    revokedAt: DataTypes.DATE,
  });

  invitations.associate = function (models) {
    invitations.belongsTo(models.spaces, {
      foreignKey: { name: "spaceId", allowNull: false },
      onDelete: "CASCADE",
    });
    invitations.belongsTo(models.users, {
      as: "createdBy",
      foreignKey: "createdById",
      onDelete: "SET NULL",
    });
  };

  return invitations;
};
