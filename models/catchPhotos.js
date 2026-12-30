// A photo that is only shown to people who can see the catch. storageId is its
// name in services/photoService.js. Older photos are public, in pins.image.
module.exports = (sequelize, DataTypes) => {
  const catchPhotos = sequelize.define(
    "catchPhotos",
    {
      storageId: { type: DataTypes.STRING, allowNull: false, unique: true },
    },
    { tableName: "catch_photos", indexes: [{ name: "pinId", fields: ["pinId"] }] },
  );

  catchPhotos.associate = function (models) {
    catchPhotos.belongsTo(models.pins, {
      foreignKey: { name: "pinId", allowNull: false },
      onDelete: "CASCADE",
    });
  };

  return catchPhotos;
};
