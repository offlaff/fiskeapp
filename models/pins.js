module.exports = (sequelize, DataTypes) => {
  const pins = sequelize.define(
    "pins",
    {
      latitude: DataTypes.DOUBLE,
      longitude: DataTypes.DOUBLE,
      length: DataTypes.DOUBLE,
      weight: DataTypes.DOUBLE,
      bait: DataTypes.ENUM("wobbler", "sluk", "flue", "mark"),
      name: DataTypes.STRING,
      date: DataTypes.DATEONLY,
      published: DataTypes.BOOLEAN,
      baitInfo: DataTypes.STRING,
      image: {
        type: DataTypes.STRING,
      },
      // null when nobody has said.
      sex: DataTypes.ENUM("male", "female"),
      origin: DataTypes.ENUM("wild", "marked", "farmed"),
      // true or false, or null when nobody has said.
      released: DataTypes.BOOLEAN,
      // Chosen by the phone, so sending a form twice saves one catch.
      submissionId: DataTypes.CHAR(32),
      // Set after a report. What is hidden is shown only to the person who
      // registered the catch, with the note.
      moderation: {
        type: DataTypes.ENUM("visible", "photo_hidden", "hidden"),
        allowNull: false,
        defaultValue: "visible",
      },
      moderationNote: DataTypes.STRING(500),
      userId: {
        type: DataTypes.INTEGER,
        allowNull: true,
      },
      speciesId: {
        type: DataTypes.INTEGER,
        allowNull: true,
      },
    },
    {
      indexes: [
        {
          name: "pins_submission",
          unique: true,
          fields: ["submissionId", "userId"],
        },
      ],
    },
  );

  pins.associate = function (models) {
    pins.belongsTo(models.users, {
      foreignKey: {
        name: "userId",
        allowNull: true,
      },
      onDelete: "SET NULL",
      onUpdate: "CASCADE",
    });

    pins.belongsTo(models.vald, {
      foreignKey: "valdId",
    });

    pins.belongsTo(models.species, {
      foreignKey: "speciesId",
      as: "species",
    });

    // A catch is shown in at most one place for now. The table allows more.
    pins.hasOne(models.catchShares, { foreignKey: "pinId", as: "share" });
    pins.hasOne(models.catchPhotos, { foreignKey: "pinId", as: "photo" });
  };

  return pins;
};
