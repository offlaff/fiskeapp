// Checks that a running site answers as it should. It only reads, so it is
// safe against production too.
//
//   npm run test:smoke -- https://fiskeapp-staging.fly.dev
const assert = require("node:assert/strict");

const CHECKS = [
  ["the database answers", "/healthz", 200, /"ok"/],
  ["the map page opens", "/s/kvaestad", 200, /<html/i],
  ["the login page opens", "/s/kvaestad/login", 200, /password/i],
  ["the catch list is served", "/s/kvaestad/pins", 200, /^\[/],
  ["the new app opens", "/app/logg-inn", 200, /id="root"/],
  ["the new app's data is closed", "/api/v1/me", 401],
  ["the approval queue is closed", "/s/kvaestad/pins/unpublished", 401],
  ["an unknown vald is refused", "/s/does-not-exist", 404],
];
const ATTEMPTS = 5;

async function check(base, [, path, status, pattern]) {
  const response = await fetch(new URL(path, base), {
    signal: AbortSignal.timeout(10000),
  });
  const body = await response.text();
  assert.equal(response.status, status, `${path} gave ${response.status}`);
  if (pattern) {
    assert.match(body.trim(), pattern, `${path} has unexpected content`);
  }
}

// The machine may be asleep, so the first check gets a few attempts.
async function waitUntilAwake(base, delay) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await check(base, CHECKS[0]);
    } catch (error) {
      if (attempt === ATTEMPTS) throw error;
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
}

async function smokeTest(base, { log = console.log, delay = 5000 } = {}) {
  await waitUntilAwake(base, delay);
  for (const entry of CHECKS) {
    await check(base, entry);
    log(`OK: ${entry[0]}`);
  }
}

if (require.main === module) {
  if (!process.argv[2]) {
    console.error("Give the address of the site.");
    process.exit(1);
  }
  smokeTest(process.argv[2]).catch((error) => {
    console.error("Smoke test failed:", error.message);
    process.exitCode = 1;
  });
}

module.exports = { smokeTest };
