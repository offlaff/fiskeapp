// The address comes from a setting, never from the request, because a request
// can claim to be for any host.
function getAppUrl() {
  const url = process.env.APP_URL;
  if (!url && process.env.NODE_ENV === "production") {
    throw new Error("Set APP_URL to the address of this site.");
  }
  return url || "http://localhost:5173";
}

module.exports = { getAppUrl };
