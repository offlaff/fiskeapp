// The species that can be registered in a space. Without any rows, it is the
// common ones.
module.exports = (sequelize, DataTypes) => {
  const spaceSpecies = sequelize.define(
    "spaceSpecies",
    {},
    {
      tableName: "space_species",
      indexes: [
        {
          name: "space_species_space_species",
          unique: true,
          fields: ["spaceId", "speciesId"],
        },
      ],
    },
  );

  spaceSpecies.associate = function (models) {
    spaceSpecies.belongsTo(models.spaces, {
      foreignKey: { name: "spaceId", allowNull: false },
      onDelete: "CASCADE",
    });
    spaceSpecies.belongsTo(models.species, {
      foreignKey: { name: "speciesId", allowNull: false },
      as: "species",
      onDelete: "CASCADE",
    });
  };

  return spaceSpecies;
};
