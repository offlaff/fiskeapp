// Who changed a role or a membership, and when. Rows are never updated.
module.exports = (sequelize, DataTypes) => {
  const auditLog = sequelize.define(
    "auditLog",
    {
      action: { type: DataTypes.STRING, allowNull: false },
      details: DataTypes.JSON,
    },
    { tableName: "audit_log", updatedAt: false },
  );

  auditLog.associate = function (models) {
    auditLog.belongsTo(models.spaces, {
      foreignKey: "spaceId",
      onDelete: "CASCADE",
    });
    for (const name of ["actorId", "targetUserId"]) {
      auditLog.belongsTo(models.users, {
        as: name.replace(/Id$/, ""),
        foreignKey: name,
        onDelete: "SET NULL",
      });
    }
  };

  return auditLog;
};
