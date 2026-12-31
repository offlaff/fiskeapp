// Single-use links sent by e-mail.
module.exports = (sequelize, DataTypes) => {
  const accountTokens = sequelize.define(
    "accountTokens",
    {
      purpose: {
        type: DataTypes.ENUM("verify_email", "reset_password"),
        allowNull: false,
      },
      tokenHash: { type: DataTypes.CHAR(64), allowNull: false, unique: true },
      expiresAt: { type: DataTypes.DATE, allowNull: false },
    },
    { tableName: "account_tokens" },
  );

  accountTokens.associate = function (models) {
    accountTokens.belongsTo(models.users, {
      foreignKey: { name: "userId", allowNull: false },
      onDelete: "CASCADE",
    });
  };

  return accountTokens;
};
