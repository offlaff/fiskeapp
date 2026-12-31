// One logged-in device.
module.exports = (sequelize, DataTypes) => {
  const sessions = sequelize.define("sessions", {
    tokenHash: { type: DataTypes.CHAR(64), allowNull: false, unique: true },
    expiresAt: { type: DataTypes.DATE, allowNull: false },
  });

  sessions.associate = function (models) {
    sessions.belongsTo(models.users, {
      foreignKey: { name: "userId", allowNull: false },
      onDelete: "CASCADE",
    });
  };

  return sessions;
};
