module.exports = (sequelize, DataTypes) => {
  const species = sequelize.define("species", {
    name: {
      type: DataTypes.STRING,
      allowNull: false,
      unique: true,
    },
    // Offered everywhere. The others only where a vald has chosen them.
    isCommon: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: true,
    },
  });

  species.associate = function (models) {
    species.hasMany(models.pins, {
      foreignKey: "speciesId",
      as: "pins",
    });
  };

  return species;
};
