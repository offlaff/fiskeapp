// How the site behaves today for visitors, members and admins at two valds.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const { PASSWORD, startApp } = require("./helpers");
const { smokeTest } = require("../scripts/smoke-test");

const CATCH = {
  name: "Ny Fisker",
  weight: "6,2",
  length: "88",
  bait: "sluk",
  baitInfo: "Sølv",
  date: "2026-07-02",
  speciesId: "1",
  lat: "59.482",
  lng: "6.251",
};

let app;
const cookies = {};

function request(url, { as, method = "GET", json, form } = {}) {
  const headers = {};
  if (as) headers.cookie = cookies[as];
  if (json) headers["content-type"] = "application/json";
  let body = json && JSON.stringify(json);
  if (form) {
    body = new FormData();
    Object.entries(form).forEach(([key, value]) => body.append(key, value));
  }
  return fetch(app.base + url, { method, headers, body });
}

function login(site, username, password = PASSWORD) {
  return request(`/s/${site}/users/login`, {
    method: "POST",
    json: { username, password },
  });
}

async function submit(as, site = "kvaestad") {
  const response = await request(`/s/${site}/pins/add-pins`, {
    as,
    method: "POST",
    form: CATCH,
  });
  assert.equal(response.status, 200);
  return (await response.json()).pin;
}

async function searchIds(site) {
  const response = await request(`/s/${site}/pins/search`, {
    method: "POST",
    json: { search: "", year: [2026] },
  });
  return (await response.json()).results.map((pin) => pin.id);
}

before(async () => {
  app = await startApp();
  for (const site of ["kvaestad", "testvald"]) {
    for (const role of ["admin", "user"]) {
      const response = await login(site, `${site}-${role}`);
      assert.equal(response.status, 200);
      const [cookie] = response.headers.getSetCookie();
      assert.match(cookie, /HttpOnly/);
      assert.match(cookie, /SameSite=Strict/);
      cookies[`${site}-${role}`] = cookie.split(";")[0];
    }
  }
});

after(() => app?.stop());

test("login accepts the e-mail address, and refuses wrong details", async () => {
  const byEmail = await login("kvaestad", "kvaestad-user@example.com");
  assert.equal(byEmail.status, 200);
  assert.equal((await login("kvaestad", "kvaestad-user", "wrong")).status, 401);
  assert.equal((await login("kvaestad", "nobody")).status, 401);
});

test("an account at one vald cannot log in at another", async () => {
  for (const username of ["kvaestad-user", "kvaestad-admin"]) {
    const response = await login("testvald", username);
    assert.equal(response.status, 403);
    assert.deepEqual(response.headers.getSetCookie(), []);
    assert.match((await response.json()).error, /ikke medlem her/);
    assert.equal((await login("testvald", username, "wrong")).status, 401);
  }
});

test("registration cannot choose its own role or vald", async () => {
  const user = {
    username: "nybruker",
    fullName: "Ny Bruker",
    email: "ny@example.com",
    password: PASSWORD,
    role: "admin",
    valdId: 2,
  };
  const url = "/s/kvaestad/users/register";
  const response = await request(url, { method: "POST", json: user });
  assert.equal(response.status, 201);
  const saved = await app.db.users.findOne({
    where: { username: user.username },
  });
  assert.equal(saved.role, "user");
  assert.equal(saved.valdId, 1);
  assert.notEqual(saved.password, PASSWORD);
  const members = await app.db.memberships.findAll({
    where: { userId: saved.id },
    include: app.db.spaces,
  });
  assert.deepEqual(
    members.map(({ role, status, space }) => [role, status, space.slug]),
    [["member", "active", "kvaestad"]],
  );

  const again = await request(url, { method: "POST", json: user });
  assert.equal(again.status, 400);
});

test("a new catch is hidden until an admin approves it", async () => {
  const pin = await submit("kvaestad-user");
  const page = `/s/kvaestad/pin/${pin.id}`;
  assert.equal((await request(page)).status, 404);
  assert.ok(!(await searchIds("kvaestad")).includes(pin.id));

  const queue = await request("/s/kvaestad/pins/unpublished", {
    as: "kvaestad-admin",
  });
  assert.ok((await queue.json()).some((row) => row.id === pin.id));

  const approval = await request(`/s/kvaestad/pins/edit/${pin.id}`, {
    as: "kvaestad-admin",
    method: "PATCH",
    form: { ...CATCH, published: "true" },
  });
  assert.equal(approval.status, 200);
  assert.equal((await request(page)).status, 200);
  assert.ok((await searchIds("kvaestad")).includes(pin.id));
  assert.ok(!(await searchIds("testvald")).includes(pin.id));
});

test("visitors cannot submit, and members cannot see the queue", async () => {
  const visitor = await request("/s/kvaestad/pins/add-pins", {
    method: "POST",
    form: CATCH,
  });
  assert.equal(visitor.status, 401);
  for (const url of ["/s/kvaestad/pins/unpublished", "/s/kvaestad/addFish"]) {
    assert.equal((await request(url)).status, 401);
    assert.equal((await request(url, { as: "kvaestad-user" })).status, 403);
  }
});

test("an admin has no access at another vald", async () => {
  const as = "testvald-admin";
  const pin = await submit("kvaestad-user");
  for (const [method, url] of [
    ["GET", "/s/kvaestad/pins/unpublished"],
    ["GET", "/s/kvaestad/pins/myPins"],
    ["GET", `/s/kvaestad/edit/${pin.id}`],
    ["PATCH", `/s/kvaestad/pins/edit/${pin.id}`],
    ["DELETE", `/s/kvaestad/pins/${pin.id}`],
  ]) {
    const form = method === "PATCH" ? CATCH : undefined;
    const response = await request(url, { as, method, form });
    assert.equal(response.status, 403, `${method} ${url}`);
  }
  assert.ok(await app.db.pins.findByPk(pin.id));
});

test("a catch cannot be reached through another vald's address", async () => {
  const as = "testvald-admin";
  const pin = await submit("kvaestad-user");
  await app.db.catchShares.update(
    { status: "approved" },
    { where: { pinId: pin.id } },
  );
  assert.equal((await request(`/s/kvaestad/pin/${pin.id}`)).status, 200);
  for (const [method, url] of [
    ["GET", `/s/testvald/pin/${pin.id}`],
    ["GET", `/s/testvald/edit/${pin.id}`],
    ["PATCH", `/s/testvald/pins/edit/${pin.id}`],
    ["DELETE", `/s/testvald/pins/${pin.id}`],
  ]) {
    const form = method === "PATCH" ? CATCH : undefined;
    const response = await request(url, { as, method, form });
    assert.equal(response.status, 404, `${method} ${url}`);
  }
  assert.ok(await app.db.pins.findByPk(pin.id));
});

test("only the owner or an admin can delete a catch", async () => {
  const [first, second] = [
    await submit("kvaestad-user"),
    await submit("kvaestad-admin"),
  ];
  const remove = (id, as) =>
    request(`/s/kvaestad/pins/${id}`, { as, method: "DELETE" });
  assert.equal((await remove(first.id)).status, 401);
  assert.equal((await remove(second.id, "kvaestad-user")).status, 403);
  assert.equal((await remove(first.id, "kvaestad-user")).status, 200);
  assert.equal((await remove(second.id, "kvaestad-admin")).status, 200);
  assert.equal(await app.db.pins.findByPk(first.id), null);
});

test("a changed or expired login is refused", async () => {
  const [cookie] = (
    await login("kvaestad", "kvaestad-admin")
  ).headers.getSetCookie();
  cookies.forged = `${cookies["kvaestad-admin"]}x`;
  cookies.expired = cookie.split(";")[0];
  const { hashToken } = require("../services/tokens");
  await app.db.sessions.update(
    { expiresAt: new Date(Date.now() - 1000) },
    { where: { tokenHash: hashToken(cookies.expired.split("=")[1]) } },
  );
  for (const as of ["forged", "expired"]) {
    const response = await request("/s/kvaestad/pins/unpublished", { as });
    assert.equal(response.status, 403);
  }
});

test("logging out ends the login on the server too", async () => {
  const [cookie] = (
    await login("kvaestad", "kvaestad-user")
  ).headers.getSetCookie();
  cookies.old = cookie.split(";")[0];
  const me = "/s/kvaestad/users/me";
  assert.equal((await request(me, { as: "old" })).status, 200);
  assert.equal(
    (await request("/s/kvaestad/logout", { as: "old" })).status,
    200,
  );
  assert.equal((await request(me, { as: "old" })).status, 403);
});

test("the smoke test passes, and fails when the database is wrong", async () => {
  const options = { log: () => {}, delay: 1 };
  await smokeTest(app.base, options);
  await app.db.vald.update({ site: "moved" }, { where: { site: "kvaestad" } });
  try {
    await assert.rejects(smokeTest(app.base, options), /gave 404/);
  } finally {
    await app.db.vald.update({ site: "kvaestad" }, { where: { site: "moved" } });
  }
});
