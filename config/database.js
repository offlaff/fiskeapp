// The one place that reads the database settings, shared by the app and the
// scripts, so they always point at the same database.
function getDatabaseConfig(env = process.env) {
  // A staging site with production's settings copied in must not start.
  if (env.APP_ENV === "staging" && !/staging/i.test(env.DB || "")) {
    throw new Error(
      "APP_ENV is staging, but the name in DB does not contain 'staging'.",
    );
  }
  return {
    host: env.DB_HOST,
    port: Number(env.DB_PORT) || 3306,
    user: env.DB_USERNAME,
    password: env.DB_PASSWORD,
    database: env.DB,
    // Keeps logins working as before mysql2 3.27, which otherwise refuses
    // MySQL 8's default login method on connections without TLS. Remove this
    // once the database connection uses TLS.
    allowPublicKeyRetrieval: true,
  };
}

module.exports = { getDatabaseConfig };
