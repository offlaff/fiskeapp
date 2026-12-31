// Accounts, groups and valds through the new API.
const assert = require("node:assert/strict");
const { after, before, beforeEach, test } = require("node:test");
const { PASSWORD, startApp } = require("./helpers");
const { ACCESS, ROLES, can } = require("../services/accessRules");
const AuthService = require("../services/authService");
const { setTransport } = require("../services/mailer");
const { createSession } = require("../services/sessionService");
const { setupVald } = require("../scripts/setup-vald");

const authService = new AuthService();
let app;
let db;
let mail = [];
let counter = 0;

before(async () => {
  app = await startApp();
  db = app.db;
});

beforeEach(() => {
  mail = [];
  setTransport((message) => mail.push(message));
});

after(() => app?.stop());

// Made directly, because registering through the site is rate limited.
async function createUser({ verified = true } = {}) {
  const name = `person${++counter}`;
  const user = await authService.registerUser({
    fullName: name,
    email: `${name}@example.com`,
    password: PASSWORD,
  });
  if (verified) await user.update({ emailVerifiedAt: new Date() });
  return { ...user.get(), cookie: `token=${await createSession(user.id)}` };
}

async function api(method, path, { as, body } = {}) {
  const response = await fetch(`${app.base}/api/v1${path}`, {
    method,
    headers: {
      ...(as && { cookie: as.cookie ?? as }),
      ...(body && { "content-type": "application/json" }),
    },
    body: body && JSON.stringify(body),
  });
  const text = await response.text();
  return {
    status: response.status,
    body: text ? JSON.parse(text) : undefined,
    cookie: response.headers.getSetCookie()[0]?.split(";")[0],
  };
}

async function expect(status, method, path, options) {
  const response = await api(method, path, options);
  assert.equal(
    response.status,
    status,
    `${method} ${path}: ${JSON.stringify(response.body)}`,
  );
  return response.body;
}

async function addMember(slug, role = "member", options) {
  const user = await createUser(options);
  const space = await db.spaces.findOne({ where: { slug } });
  const membership = await db.memberships.create({
    spaceId: space.id,
    userId: user.id,
    role,
  });
  return { ...user, memberId: membership.id };
}

// A group with one person in each role.
async function createGroup() {
  const owner = await createUser();
  const { slug } = await expect(201, "POST", "/spaces", {
    as: owner,
    body: { name: "Ørretgjengen" },
  });
  const people = { owner };
  for (const role of ["member", "moderator", "admin"]) {
    people[role] = await addMember(slug, role);
  }
  const membership = await db.memberships.findOne({
    where: { userId: owner.id },
  });
  owner.memberId = membership.id;
  return { slug, ...people };
}

async function invite(slug, as, body = { maxUses: 5, days: 7 }) {
  return expect(201, "POST", `/spaces/${slug}/invitations`, { as, body });
}

async function waitForMail() {
  for (let i = 0; i < 100 && mail.length === 0; i++) {
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.equal(mail.length, 1);
  return new URL(mail.pop().text.match(/http\S+/)[0]).hash.slice(1);
}

test("the access table refuses unknown roles, types and actions", () => {
  for (const [action, row] of Object.entries(ACCESS)) {
    for (const type of ["group", "vald"]) {
      assert.ok(row[type] === null || ROLES.includes(row[type]), action);
      for (const role of [null, undefined, "", "boss"]) {
        assert.equal(can(type, role, action), false);
      }
    }
    assert.equal(can("club", "owner", action), false);
  }
  assert.equal(can("group", "owner", "members.everything"), false);
});

test("register, verify the e-mail and log in on another device", async () => {
  const body = {
    fullName: "Ny Person",
    email: "ny.person@example.com",
    password: PASSWORD,
    role: "admin",
    status: "active",
    emailVerifiedAt: "2026-01-01",
    valdId: 1,
  };
  const registered = await api("POST", "/auth/register", { body });
  assert.equal(registered.status, 201);
  const { id } = await db.users.findOne({ where: { email: body.email } });
  assert.deepEqual(registered.body, {
    id,
    name: "Ny Person",
    email: body.email,
    emailVerified: false,
    returnedCount: 0,
    spaces: [],
  });
  const token = await waitForMail();
  await expect(204, "POST", "/auth/verify-email", { body: { token } });
  await expect(400, "POST", "/auth/verify-email", { body: { token } });
  const me = await expect(200, "GET", "/me", { as: registered.cookie });
  assert.equal(me.emailVerified, true);

  await expect(400, "POST", "/auth/register", { body });
  const login = await api("POST", "/auth/login", { body });
  assert.equal(login.status, 200);
  await expect(204, "POST", "/auth/logout", { as: login.cookie });
  await expect(401, "GET", "/me", { as: login.cookie });
  await expect(200, "GET", "/me", { as: registered.cookie });
});

test("only hashes of logins and links are stored", async () => {
  const user = await createUser({ verified: false });
  await expect(204, "POST", "/auth/verification", { as: user });
  const token = await waitForMail();
  const stored = JSON.stringify([
    await db.sessions.findAll(),
    await db.accountTokens.findAll(),
  ]);
  assert.ok(!stored.includes(token));
  assert.ok(!stored.includes(user.cookie.split("=")[1]));
});

test("a new password logs out every device, and the link works once", async () => {
  const user = await createUser({ verified: false });
  const forgot = (email) =>
    expect(204, "POST", "/auth/forgot-password", { body: { email } });
  await forgot("nobody@example.com");
  await forgot(user.email);
  const token = await waitForMail();
  const reset = (password, value = token) =>
    api("POST", "/auth/reset-password", { body: { token: value, password } });
  assert.equal((await reset("short")).status, 400);
  assert.equal((await reset("a-new-password", "guess")).status, 400);
  assert.equal((await reset("a-new-password")).status, 204);
  assert.equal((await reset("another-password")).status, 400);
  await expect(401, "GET", "/me", { as: user });

  const login = (password) =>
    api("POST", "/auth/login", { body: { email: user.email, password } });
  assert.equal((await login(PASSWORD)).status, 401);
  const device = await login("a-new-password");
  assert.equal(device.body.emailVerified, true);

  const change = await api("POST", "/auth/password", {
    as: device.cookie,
    body: { currentPassword: "a-new-password", newPassword: PASSWORD },
  });
  assert.equal(change.status, 204);
  await expect(401, "GET", "/me", { as: device.cookie });
  await expect(200, "GET", "/me", { as: change.cookie });
  await expect(400, "POST", "/auth/password", {
    as: change.cookie,
    body: { currentPassword: "wrong", newPassword: "whatever-else" },
  });
});

test("expired links and suspended accounts do not work", async () => {
  const user = await createUser({ verified: false });
  await expect(204, "POST", "/auth/verification", { as: user });
  const token = await waitForMail();
  await db.accountTokens.update(
    { expiresAt: new Date(Date.now() - 1000) },
    { where: { userId: user.id } },
  );
  await expect(400, "POST", "/auth/verify-email", { body: { token } });

  await db.users.update({ status: "suspended" }, { where: { id: user.id } });
  await expect(401, "GET", "/me", { as: user });
  await expect(401, "POST", "/auth/login", {
    body: { email: user.email, password: "wrong-password" },
  });
  await expect(403, "POST", "/auth/login", {
    body: { email: user.email, password: PASSWORD },
  });
});

test("without an e-mail service the site says so", async () => {
  setTransport(null);
  const user = await createUser({ verified: false });
  await expect(503, "POST", "/auth/verification", { as: user });
  for (const email of [user.email, "nobody@example.com"]) {
    await expect(503, "POST", "/auth/forgot-password", { body: { email } });
  }
  assert.equal(await db.accountTokens.count({ where: { userId: user.id } }), 0);
});

test("a username cannot stand in for someone's e-mail address", async () => {
  const user = await createUser();
  // Possible before usernames with @ were refused.
  await db.users.create({
    username: user.email,
    email: "imposter@example.com",
    password: "not a hash",
  });
  await expect(200, "POST", "/auth/login", {
    body: { email: user.email, password: PASSWORD },
  });
  const { errors } = await authService.validateRegistration({
    fullName: "Ny Person",
    username: "a@example.com",
    email: "b@example.com",
    password: PASSWORD,
  });
  assert.equal(errors.length, 1);
});

test("one person is admin in a group and an ordinary member at a vald", async () => {
  const { slug, admin } = await createGroup();
  await expect(200, "POST", "/spaces/kvaestad/join", { as: admin });
  const { spaces } = await expect(200, "GET", "/me", { as: admin });
  assert.deepEqual(
    spaces.map(({ type, role }) => `${type} ${role}`).sort(),
    ["group admin", "vald member"],
  );
  await expect(200, "GET", `/spaces/${slug}/invitations`, { as: admin });
  for (const [method, path, body] of [
    ["GET", "/spaces/kvaestad/members"],
    ["GET", "/spaces/kvaestad/invitations"],
    ["POST", "/spaces/kvaestad/invitations", { maxUses: 1, days: 1 }],
    ["PATCH", "/spaces/kvaestad/members/1", { role: "member" }],
    ["DELETE", "/spaces/kvaestad/members/1"],
  ]) {
    await expect(403, method, path, { as: admin, body });
  }

  // The same limits on the old pages.
  const old = async (path) =>
    (
      await fetch(`${app.base}/s/kvaestad${path}`, {
        headers: { cookie: admin.cookie },
      })
    ).status;
  assert.equal(await old("/users/me"), 200);
  assert.equal(await old("/submitFish"), 200);
  assert.equal(await old("/pins/unpublished"), 403);
  assert.equal(await old("/addFish"), 403);
});

test("a hidden group looks like one that does not exist", async () => {
  const { slug, member } = await createGroup();
  const outsider = await createUser();
  const missing = await expect(404, "GET", "/spaces/no-such-group");
  for (const as of [undefined, outsider]) {
    assert.deepEqual(await expect(404, "GET", `/spaces/${slug}`, { as }), missing);
  }
  for (const [method, path] of [
    ["GET", "members"],
    ["GET", "invitations"],
    ["POST", "join"],
    ["POST", "leave"],
    ["DELETE", `members/${member.memberId}`],
  ]) {
    const url = `/spaces/${slug}/${path}`;
    assert.deepEqual(await expect(404, method, url, { as: outsider }), missing);
    await expect(401, method, url);
  }
});

test("members see names in a group, and only admins do in a vald", async () => {
  const { slug, member, admin } = await createGroup();
  for (const as of [member, admin]) {
    const list = await expect(200, "GET", `/spaces/${slug}/members`, { as });
    assert.equal(list.length, 4);
    assert.equal(list[0].role, "owner");
    assert.doesNotMatch(JSON.stringify(list), /example\.com|password/);
    assert.equal(list.filter((item) => item.canManage).length, as === admin ? 2 : 0);
  }
  await expect(403, "GET", "/spaces/kvaestad/members", {
    as: await addMember("kvaestad", "moderator"),
  });
  const list = await expect(200, "GET", "/spaces/kvaestad/members", {
    as: await addMember("kvaestad", "admin"),
  });
  assert.match(list[0].email, /example\.com/);
  assert.doesNotMatch(JSON.stringify(list), /password/);
});

test("roles can only be changed downwards", async () => {
  const { slug, owner, admin, moderator, member } = await createGroup();
  const otherAdmin = await addMember(slug, "admin");
  const change = (as, target, role) =>
    api("PATCH", `/spaces/${slug}/members/${target.memberId}`, {
      as,
      body: { role },
    }).then((response) => response.status);

  assert.equal(await change(member, moderator, "member"), 403);
  assert.equal(await change(moderator, member, "moderator"), 403);
  assert.equal(await change(admin, admin, "owner"), 403);
  assert.equal(await change(admin, owner, "member"), 403);
  assert.equal(await change(admin, otherAdmin, "member"), 403);
  assert.equal(await change(admin, member, "admin"), 403);
  assert.equal(await change(admin, member, "boss"), 403);
  assert.equal(await change(admin, member, "constructor"), 403);
  assert.equal(await change(admin, member, "moderator"), 204);
  assert.equal(await change(owner, member, "admin"), 204);

  const unverified = await addMember(slug, "member", { verified: false });
  assert.equal(await change(owner, unverified, "moderator"), 409);

  const remove = (as, target) =>
    api("DELETE", `/spaces/${slug}/members/${target.memberId}`, { as }).then(
      (response) => response.status,
    );
  assert.equal(await remove(moderator, unverified), 403);
  assert.equal(await remove(admin, owner), 403);
  assert.equal(await remove(admin, otherAdmin), 403);
  assert.equal(await remove(owner, otherAdmin), 204);
});

test("a member of another space cannot be reached by their number", async () => {
  const [first, second] = [await createGroup(), await createGroup()];
  const url = `/spaces/${first.slug}/members/${second.member.memberId}`;
  await expect(404, "DELETE", url, { as: first.owner });
  await expect(404, "PATCH", url, { as: first.owner, body: { role: "admin" } });
  const { id } = await invite(second.slug, second.owner);
  await expect(404, "DELETE", `/spaces/${first.slug}/invitations/${id}`, {
    as: first.owner,
  });
});

test("a removed member loses access at once, and needs an admin to return", async () => {
  const { slug, admin, moderator } = await createGroup();
  const { token } = await invite(slug, admin);
  await expect(200, "GET", `/spaces/${slug}`, { as: moderator });
  await expect(204, "DELETE", `/spaces/${slug}/members/${moderator.memberId}`, {
    as: admin,
  });
  await expect(404, "GET", `/spaces/${slug}`, { as: moderator });

  const back = await expect(200, "POST", `/invitations/${token}/accept`, {
    as: moderator,
  });
  assert.equal(back.role, null);
  assert.equal(back.isWaiting, true);
  // They see the name they are waiting for, and nothing else.
  const waiting = await expect(200, "GET", `/spaces/${slug}`, { as: moderator });
  assert.equal(waiting.isWaiting, true);
  assert.deepEqual(waiting.allowed, []);
  await expect(403, "GET", `/spaces/${slug}/members`, { as: moderator });
  await expect(403, "GET", `/spaces/${slug}/invitations`, { as: moderator });

  // Withdrawing and trying again does not get around the admin.
  await expect(204, "POST", `/spaces/${slug}/leave`, { as: moderator });
  await expect(404, "GET", `/spaces/${slug}`, { as: moderator });
  const again = await expect(200, "POST", `/invitations/${token}/accept`, {
    as: moderator,
  });
  assert.equal(again.isWaiting, true);
  await expect(
    204,
    "POST",
    `/spaces/${slug}/members/${moderator.memberId}/accept`,
    { as: admin },
  );
  const space = await expect(200, "GET", `/spaces/${slug}`, { as: moderator });
  assert.equal(space.role, "member");
});

test("a removed member is also shut out of the old pages", async () => {
  const admin = await addMember("testvald", "admin");
  const user = await createUser();
  await expect(200, "POST", "/spaces/testvald/join", { as: user });
  const row = () => db.users.findByPk(user.id);
  const page = async () =>
    (
      await fetch(`${app.base}/s/testvald/submitFish`, {
        headers: { cookie: user.cookie },
      })
    ).status;
  assert.equal(await page(), 200);
  assert.notEqual((await row()).valdId, null);

  const { id } = await db.memberships.findOne({ where: { userId: user.id } });
  await expect(204, "DELETE", `/spaces/testvald/members/${id}`, { as: admin });
  assert.equal(await page(), 403);
  assert.equal((await row()).valdId, null);

  // An open vald does not let them straight back in, and neither does login.
  const again = await expect(200, "POST", "/spaces/testvald/join", {
    as: user,
  });
  assert.equal(again.isWaiting, true);
  await expect(200, "POST", "/auth/login", {
    body: { email: user.email, password: PASSWORD },
  });
  assert.equal(await page(), 403);
});

test("there is always an owner", async () => {
  const { slug, owner, admin } = await createGroup();
  const leave = (as) =>
    api("POST", `/spaces/${slug}/leave`, { as }).then(({ status }) => status);
  assert.equal(await leave(owner), 409);
  await expect(204, "PATCH", `/spaces/${slug}/members/${admin.memberId}`, {
    as: owner,
    body: { role: "owner" },
  });
  // Both try to leave at the same time. Only one can.
  assert.deepEqual(
    (await Promise.all([leave(owner), leave(admin)])).sort(),
    [204, 409],
  );
});

test("an invitation stops when it is used up, expired or withdrawn", async () => {
  const { slug, admin, member } = await createGroup();
  await expect(403, "POST", `/spaces/${slug}/invitations`, {
    as: member,
    body: { maxUses: 1, days: 1 },
  });
  for (const body of [
    {},
    { maxUses: 0, days: 1 },
    { maxUses: 1, days: 400 },
    { maxUses: "5", days: 1 },
  ]) {
    await expect(400, "POST", `/spaces/${slug}/invitations`, { as: admin, body });
  }

  const { token } = await invite(slug, admin, { maxUses: 1, days: 1 });
  const preview = await expect(200, "GET", `/invitations/${token}`);
  assert.equal(preview.spaceName, "Ørretgjengen");
  assert.equal(preview.memberCount, 4);
  assert.doesNotMatch(JSON.stringify(preview), new RegExp(slug));
  const accept = (as, value = token) =>
    api("POST", `/invitations/${value}/accept`, { as }).then(
      ({ status }) => status,
    );
  assert.equal(await accept(undefined), 401);
  assert.equal(await accept(member), 200); // already a member, uses nothing
  const people = await Promise.all([createUser(), createUser(), createUser()]);
  const results = await Promise.all(people.map((user) => accept(user)));
  assert.deepEqual(results.sort(), [200, 404, 404]);
  await expect(404, "GET", `/invitations/${token}`);

  const user = await createUser();
  const expired = await invite(slug, admin);
  await db.invitations.update(
    { expiresAt: new Date(Date.now() - 1000) },
    { where: { id: expired.id } },
  );
  assert.equal(await accept(user, expired.token), 404);

  const withdrawn = await invite(slug, admin);
  const list = await expect(200, "GET", `/spaces/${slug}/invitations`, {
    as: admin,
  });
  assert.deepEqual(
    list.map((item) => item.id),
    [withdrawn.id],
  );
  assert.ok(!JSON.stringify(list).includes(withdrawn.token));
  await expect(204, "DELETE", `/spaces/${slug}/invitations/${withdrawn.id}`, {
    as: admin,
  });
  assert.equal(await accept(user, withdrawn.token), 404);
});

test("an unverified account can join one group and any open vald", async () => {
  const { slug, admin } = await createGroup();
  const { token } = await invite(slug, admin);
  const other = await createGroup();
  const second = await invite(other.slug, other.admin);
  const user = await createUser({ verified: false });
  await expect(403, "POST", "/spaces", { as: user, body: { name: "Gruppe" } });
  await expect(200, "POST", `/invitations/${token}/accept`, { as: user });
  const refused = await expect(
    403,
    "POST",
    `/invitations/${second.token}/accept`,
    { as: user },
  );
  assert.equal(refused.error.code, "email_not_verified");
  for (const vald of ["kvaestad", "testvald"]) {
    const joined = await expect(200, "POST", `/spaces/${vald}/join`, {
      as: user,
    });
    assert.equal(joined.role, "member");
  }
});

test("a sign at a vald leads to its page, and joining needs no invitation", async () => {
  const owner = await createUser();
  await setupVald({ slug: "skilt", name: "Skilt", river: "Testelva" });
  await setupVald({ slug: "skilt", owner: owner.email });
  const { url } = await expect(200, "GET", "/spaces/skilt/sign", { as: owner });
  assert.equal(new URL(url).pathname, "/v/skilt");

  const response = await fetch(`${app.base}/v/skilt`, { redirect: "manual" });
  assert.equal(response.status, 302);
  assert.equal(response.headers.get("location"), "/app/vald/skilt");
  // It cannot be used to send people to another site.
  const outside = await fetch(`${app.base}/v/%2F%2Fexample.com`, {
    redirect: "manual",
  });
  assert.equal(
    outside.headers.get("location"),
    "/app/vald/%2F%2Fexample.com",
  );

  // The page can be read before logging in.
  const seen = await expect(200, "GET", "/spaces/skilt");
  assert.equal(seen.name, "Skilt");
  assert.equal(seen.role, null);

  const angler = await createUser({ verified: false });
  await expect(401, "POST", "/spaces/skilt/join");
  const joined = await expect(200, "POST", "/spaces/skilt/join", { as: angler });
  assert.equal(joined.role, "member");
  // Scanning the same sign again changes nothing.
  await expect(200, "POST", "/spaces/skilt/join", { as: angler });

  await expect(403, "GET", "/spaces/skilt/sign", { as: angler });
  await expect(401, "GET", "/spaces/skilt/sign");
  const group = await createGroup();
  await expect(404, "GET", `/spaces/${group.slug}/sign`, { as: group.admin });
});

test("a vald that asks for approval puts new people on a waiting list", async () => {
  await setupVald({ slug: "stengt", name: "Stengt", river: "Testelva" });
  await db.spaces.update(
    { joinPolicy: "request" },
    { where: { slug: "stengt" } },
  );
  const owner = await createUser();
  await setupVald({ slug: "stengt", owner: owner.email });
  const user = await createUser();
  const joined = await expect(200, "POST", "/spaces/stengt/join", { as: user });
  assert.equal(joined.isWaiting, true);
  assert.deepEqual(joined.allowed, []);
  const list = await expect(200, "GET", "/spaces/stengt/members", { as: owner });
  const waiting = list.find((item) => item.status === "waiting");
  await expect(204, "POST", `/spaces/stengt/members/${waiting.id}/accept`, {
    as: owner,
  });
  const space = await expect(200, "GET", "/spaces/stengt", { as: user });
  assert.equal(space.role, "member");
});

test("someone who registered on the previous version gets in at login", async () => {
  const user = await createUser();
  const { valdId } = await db.spaces.findOne({ where: { slug: "testvald" } });
  await db.users.update(
    { valdId, role: "admin" },
    { where: { id: user.id } },
  );
  const { spaces } = await expect(200, "POST", "/auth/login", {
    body: { email: user.email, password: PASSWORD },
  });
  assert.deepEqual(
    spaces.map(({ slug, role }) => [slug, role]),
    [["testvald", "admin"]],
  );
});

test("changes to roles and members are recorded", async () => {
  const { slug, owner, member } = await createGroup();
  const path = `/spaces/${slug}/members/${member.memberId}`;
  await expect(204, "PATCH", path, { as: owner, body: { role: "moderator" } });
  await expect(204, "DELETE", path, { as: owner });
  const space = await db.spaces.findOne({ where: { slug } });
  const log = await db.auditLog.findAll({
    where: { spaceId: space.id },
    order: ["id"],
  });
  assert.deepEqual(
    log.map((row) => [row.action, row.actorId, row.targetUserId, row.details]),
    [
      ["group.created", owner.id, null, null],
      ["member.role", owner.id, member.id, { from: "member", to: "moderator" }],
      ["member.removed", owner.id, member.id, null],
    ],
  );
});

test("unknown API addresses and broken requests get a clean answer", async () => {
  await expect(404, "GET", "/nothing-here");
  const response = await fetch(`${app.base}/api/v1/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{",
  });
  assert.equal(response.status, 400);
  assert.doesNotMatch(await response.text(), /node_modules/);
  for (const body of [{}, { email: { a: 1 }, password: ["x"] }]) {
    await expect(401, "POST", "/auth/login", { body });
  }
});
