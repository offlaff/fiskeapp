// A group or a vald. A vald also has a row in valds, which its catches use.
module.exports = (sequelize, DataTypes) => {
  const spaces = sequelize.define("spaces", {
    type: { type: DataTypes.ENUM("group", "vald"), allowNull: false },
    name: { type: DataTypes.STRING, allowNull: false },
    slug: { type: DataTypes.STRING, allowNull: false, unique: true },
    joinPolicy: {
      type: DataTypes.ENUM("invite", "request", "open"),
      allowNull: false,
    },
    status: {
      type: DataTypes.ENUM("active", "closed"),
      allowNull: false,
      defaultValue: "active",
    },
  });

  spaces.associate = function (models) {
    spaces.belongsTo(models.vald, {
      foreignKey: { name: "valdId", unique: true },
      onDelete: "RESTRICT",
    });
    spaces.hasMany(models.memberships, { foreignKey: "spaceId" });
  };

  return spaces;
};
