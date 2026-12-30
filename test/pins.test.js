// Runs against a throwaway MySQL database and deletes its tables. See README.
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const path = require("node:path");
const { after, before, beforeEach, test } = require("node:test");

if (!/_test$/.test(process.env.TEST_DB || "")) {
  throw new Error("Set TEST_DB to a throwaway database ending in _test");
}
process.env.DB = process.env.TEST_DB;
process.env.JWT_SECRET = "test-secret";
process.env.CLOUDINARY_URL = "cloudinary://key:secret@test";

// Stand-in for Cloudinary, so no test contacts the real service.
const { uploader } = require("cloudinary").v2;
let cloudinaryFails = false;
let uploads = [];
uploader.upload_stream = (options, callback) => ({
  end(buffer) {
    uploads.push({ options, buffer });
    if (cloudinaryFails) return callback({ message: "down" });
    callback(null, {
      secure_url: `https://res.cloudinary.com/test/${options.public_id}.png`,
    });
  },
});

const app = require("../app");
const db = require("../db");
const PinService = require("../services/pinService");
const AuthService = require("../services/authService");
const { createSession } = require("../services/sessionService");
const { createVald } = require("../services/spaceService");

const PNG = Buffer.from("89504e470d0a1a0a0000", "hex");
const JPEG = Buffer.from("ffd8ffe000104a464946", "hex");
const authService = new AuthService();
let server;
let base;
let valdId;
let users;

const CATCH = {
  name: "Test Fisker",
  weight: "4,4",
  length: "75",
  bait: "flue",
  baitInfo: "Rød",
  date: "2026-07-01",
  speciesId: "1",
};

function send(method, url, { user, fields = {}, image, type } = {}) {
  const body = new FormData();
  Object.entries(fields).forEach(([key, value]) => body.append(key, value));
  if (image) {
    body.append("image", new Blob([image], { type }), "photo.png");
  }
  const headers = user ? { cookie: user.cookie } : {};
  return fetch(base + url, { method, body, headers });
}

function createPin(values = {}) {
  return db.pins.create({
    ...CATCH,
    weight: 4.4,
    length: 75,
    latitude: 59.45,
    longitude: 6.38,
    published: true,
    userId: users.owner.id,
    valdId,
    ...values,
  });
}

before(async () => {
  await db.sequelize.sync({ force: true });
  const space = await createVald({ name: "Test", river: "Test", slug: "test" });
  valdId = space.valdId;
  await db.species.bulkCreate([{ name: "Laks" }, { name: "Fjellørret" }]);
  users = {};
  for (const [username, role] of [
    ["owner", "member"],
    ["other", "member"],
    ["boss", "admin"],
  ]) {
    const user = await authService.registerUser({
      username,
      fullName: username,
      email: `${username}@example.com`,
      password: "correct-password",
      space,
    });
    await db.memberships.update({ role }, { where: { userId: user.id } });
    user.cookie = `token=${await createSession(user.id)}`;
    users[username] = user;
  }
  server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  base = `http://127.0.0.1:${server.address().port}/s/test`;
});

beforeEach(async () => {
  cloudinaryFails = false;
  uploads = [];
  await db.pins.destroy({ where: {} });
});

after(async () => {
  server?.close();
  await db.sequelize.close();
});

test("only real image files are accepted, new and edited", async () => {
  const image = Buffer.from("not an image");
  const pin = await createPin();
  for (const [method, url] of [
    ["POST", "/pins/add-pins"],
    ["PATCH", `/pins/edit/${pin.id}`],
  ]) {
    const response = await send(method, url, {
      user: users.owner,
      fields: CATCH,
      image,
      type: "image/png",
    });
    assert.equal(response.status, 400);
    assert.match((await response.json()).errors[0].msg, /JPG- eller PNG/);
  }
  assert.equal(uploads.length, 0);
  assert.equal(await db.pins.count(), 1);
});

test("real photos are uploaded and saved with an https address", async () => {
  for (const image of [PNG, JPEG]) {
    const response = await send("POST", "/pins/add-pins", {
      user: users.owner,
      fields: { ...CATCH, lat: 59.45, lng: 6.38 },
      image,
      type: "image/png",
    });
    assert.equal(response.status, 200);
    const { pin } = await response.json();
    assert.match(pin.image, /^https:/);
    assert.equal(pin.published, false);
    assert.equal(pin.weight, 4.4);
  }
  assert.notEqual(uploads[0].options.public_id, uploads[1].options.public_id);
  assert.deepEqual(uploads[1].buffer, JPEG);
});

test("a photo over 4 MB is refused with a message", async () => {
  const response = await send("POST", "/pins/add-pins", {
    user: users.owner,
    fields: CATCH,
    image: Buffer.concat([PNG, Buffer.alloc(4 * 1024 * 1024)]),
    type: "image/png",
  });
  assert.equal(response.status, 400);
  assert.match((await response.json()).errors[0].msg, /4 MB/);
});

test("a failed photo upload gives a message and saves nothing", async () => {
  cloudinaryFails = true;
  const pin = await createPin();
  const options = {
    user: users.owner,
    fields: { ...CATCH, name: "Endret" },
    image: PNG,
    type: "image/png",
  };
  for (const [method, url] of [
    ["POST", "/pins/add-pins"],
    ["PATCH", `/pins/edit/${pin.id}`],
  ]) {
    const response = await send(method, url, options);
    assert.equal(response.status, 502);
    assert.match((await response.json()).errors[0].msg, /ikke lagret/);
  }
  await pin.reload();
  assert.equal(pin.name, CATCH.name);
  assert.equal(pin.published, true);
  assert.equal(await db.pins.count(), 1);
});

test("an owner's edit sends an approved catch back to approval", async () => {
  const pin = await createPin();
  const response = await send("PATCH", `/pins/edit/${pin.id}`, {
    user: users.owner,
    fields: { ...CATCH, weight: "25", published: "true" },
  });
  assert.deepEqual(await response.json(), { success: true, published: false });
  await pin.reload();
  assert.equal(pin.weight, 25);
  assert.equal(pin.published, false);
});

test("an admin can approve, edit and unpublish", async () => {
  const pin = await createPin({ published: false });
  for (const [published, expected] of [
    ["true", true],
    [undefined, true],
    ["false", false],
  ]) {
    const response = await send("PATCH", `/pins/edit/${pin.id}`, {
      user: users.boss,
      fields: { ...CATCH, baitInfo: "", ...(published && { published }) },
    });
    assert.equal(response.status, 200);
    await pin.reload();
    assert.equal(pin.published, expected);
  }
  assert.equal(pin.baitInfo, "");
});

test("other users and visitors cannot edit a catch", async () => {
  const pin = await createPin();
  const url = `/pins/edit/${pin.id}`;
  const fields = { ...CATCH, name: "Endret" };
  const other = await send("PATCH", url, { user: users.other, fields });
  const visitor = await send("PATCH", url, { fields });
  assert.equal(other.status, 403);
  assert.equal(visitor.status, 401);
  await pin.reload();
  assert.equal(pin.name, CATCH.name);
  assert.equal(pin.published, true);
});

test("the edit form preselects the species, and errors are listed", async () => {
  const pin = await createPin({ speciesId: 2 });
  const page = await fetch(`${base}/edit/${pin.id}`, {
    headers: { cookie: users.boss.cookie },
  });
  assert.match(await page.text(), /<option selected value="2">/);

  const response = await send("PATCH", `/pins/edit/${pin.id}`, {
    user: users.boss,
    fields: { ...CATCH, speciesId: "" },
  });
  assert.equal(response.status, 400);
  assert.match((await response.json()).errors[0].msg, /Fiskeslag/);
});

test("year filters follow the calendar and the published catches", async () => {
  await createPin({ date: "2024-06-01" });
  await createPin({ date: "2019-06-01", published: false });
  const service = new PinService();
  // Already 2027 in Norway, still 2026 in UTC.
  const filters = await service.getYearFilters(
    valdId,
    new Date("2026-12-31T23:30:00Z"),
  );
  assert.deepEqual(filters, {
    years: [2024, 2027],
    defaultYears: [2026, 2027],
  });
  assert.match(await (await fetch(base)).text(), /value="2024"/);
});

test("Din oversikt does not return account details", async () => {
  await createPin({ published: false });
  const response = await fetch(`${base}/pins/myPins`, {
    headers: { cookie: users.owner.cookie },
  });
  const body = await response.text();
  assert.equal(JSON.parse(body).length, 1);
  assert.doesNotMatch(body, /password|example\.com/);
});

test("login works, and is limited after repeated failures", async () => {
  const login = (username, password) =>
    fetch(`${base}/users/login`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-forwarded-for": "203.0.113.1",
      },
      body: JSON.stringify({ username, password }),
    });
  for (let i = 0; i < 12; i++) {
    assert.equal((await login("owner", "correct-password")).status, 200);
  }
  for (let i = 0; i < 10; i++) {
    assert.equal((await login("owner", "wrong")).status, 401);
  }
  const limited = await login("OWNER ", "wrong");
  assert.equal(limited.status, 429);
  assert.match((await limited.json()).error, /For mange/);
  assert.equal((await login("other", "correct-password")).status, 200);
});

test("duplicate indexes are listed first, and removed only with --apply", async () => {
  const count = async () =>
    (await db.sequelize.query("SHOW INDEX FROM users"))[0].length;
  const run = (...args) =>
    execFileSync(
      process.execPath,
      [path.join(__dirname, "../scripts/drop-duplicate-indexes.js"), ...args],
      { env: process.env, encoding: "utf8" },
    );
  const original = await count();
  await db.sequelize.sync({ alter: true });
  await db.sequelize.sync({ alter: true });
  assert.ok((await count()) > original);
  const duplicated = await count();
  run();
  assert.equal(await count(), duplicated);
  run("--apply");
  assert.equal(await count(), original);
  await assert.rejects(
    db.users.create({ username: "owner", email: "new@example.com" }),
  );
});
