// A photo of a deleted account that is still in storage. source is a storageId
// from catch_photos, or an address from pins.image.
module.exports = (sequelize, DataTypes) =>
  sequelize.define(
    "photoRemovals",
    { source: { type: DataTypes.STRING, allowNull: false } },
    { tableName: "photo_removals" },
  );
