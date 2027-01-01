// Catches without an account, from the sign at a vald, and days when nobody
// caught anything.
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const { after, before, test } = require("node:test");
const { createImage, startApp, usePhotoStore } = require("./helpers");
const { getToday } = require("../services/catchInput");
const { createSession } = require("../services/sessionService");

const CATCH = {
  name: "Gjest Fisker",
  speciesId: "1",
  weight: "6,2",
  length: "",
  date: "2026-07-14",
  bait: "mark",
  baitInfo: "",
  sex: "female",
  origin: "marked",
  released: "true",
  location: "hidden",
  latitude: "59.4812",
  longitude: "6.2534",
};

const store = usePhotoStore();
let app;
let db;
let counter = 0;

before(async () => {
  app = await startApp();
  db = app.db;
});

after(() => app?.stop());

async function createUser() {
  const name = `person${++counter}`;
  const user = await db.users.create({
    fullName: name,
    email: `${name}@example.com`,
  });
  return { id: user.id, cookie: `token=${await createSession(user.id)}` };
}

async function createVald(values = {}) {
  const slug = `gjestevald-${++counter}`;
  const { createVald } = require("../services/spaceService");
  const space = await createVald({ name: "Gjestevald", river: "Elva", slug });
  await space.update(values);
  const people = {};
  for (const role of ["member", "moderator"]) {
    people[role] = await createUser();
    await db.memberships.create({
      spaceId: space.id,
      userId: people[role].id,
      role,
    });
  }
  return { space, slug, ...people };
}

async function call(status, method, path, { as, form, image, body } = {}) {
  const headers = as ? { cookie: as.cookie } : {};
  let data;
  if (form) {
    data = new FormData();
    Object.entries(form).forEach(([key, value]) => data.append(key, value));
    if (image) data.append("image", new Blob([image]), "photo.jpg");
  } else if (body) {
    headers["content-type"] = "application/json";
    data = JSON.stringify(body);
  }
  const response = await fetch(`${app.base}/api/v1${path}`, {
    method,
    headers,
    body: data,
  });
  const text = await response.text();
  assert.equal(response.status, status, `${method} ${path}: ${text}`);
  return text ? JSON.parse(text) : null;
}

const newId = () => crypto.randomBytes(16).toString("hex");

const send = (slug, values = {}, image, status = 204) =>
  call(status, "POST", `/spaces/${slug}/guest-catches`, {
    form: { ...CATCH, submissionId: newId(), ...values },
    image,
  });

const listWaiting = (slug, as) =>
  call(200, "GET", `/spaces/${slug}/waiting`, { as });

const review = (as, item, status, expected = 204) =>
  call(expected, "POST", `/catches/${item.id}/review`, {
    as,
    body: { status, revision: item.revision, note: "" },
  });

test("a catch without an account waits for approval, and is then shown", async () => {
  const { slug, member, moderator } = await createVald();
  const open = await call(200, "GET", `/spaces/${slug}`);
  assert.equal(open.guestReports, true);
  await send(slug, {}, await createImage());

  const before = await call(200, "GET", `/spaces/${slug}/catches`);
  assert.equal(before.catches.length, 0);
  const [item] = await listWaiting(slug, moderator);
  assert.equal(item.isFromGuest, true);
  assert.equal(item.can.return, false);
  assert.equal(item.can.block, false);
  assert.deepEqual(
    [item.name, item.sex, item.origin, item.bait, item.released],
    ["Gjest Fisker", "female", "marked", "mark", true],
  );
  for (const as of [undefined, member]) {
    await call(404, "GET", `/catches/${item.id}`, { as });
  }

  await review(moderator, item, "returned", 403);
  await review(moderator, item, "approved");
  const { catches } = await call(200, "GET", `/spaces/${slug}/catches`);
  assert.equal(catches.length, 1);
  assert.equal(catches[0].location, "hidden");
  assert.equal(catches[0].position, null);
  assert.equal("isFromGuest" in catches[0], false);
});

test("the same form sent again is one catch, with the latest changes", async () => {
  const { slug, moderator } = await createVald();
  const submissionId = newId();
  const image = await createImage();
  await Promise.all([
    send(slug, { submissionId }, image),
    send(slug, { submissionId }, image),
  ]);
  const photoCount = store.photos.size;
  await send(slug, { submissionId }, image);
  assert.equal(store.photos.size, photoCount);

  await send(slug, { submissionId, weight: "7,1" });
  assert.equal(store.photos.size, photoCount - 1);
  const waiting = await listWaiting(slug, moderator);
  assert.equal(waiting.length, 1);
  assert.equal(waiting[0].weight, 7.1);
  assert.equal(waiting[0].photo, null);
  assert.equal(waiting[0].revision, 2);

  await review(moderator, waiting[0], "approved");
  await send(slug, { submissionId, weight: "7,1" });
  await send(slug, { submissionId, weight: "9" }, undefined, 409);
  const other = await createVald();
  await send(other.slug, { submissionId }, undefined, 409);
});

test("rejecting or removing a catch nobody owns deletes it and the photo", async () => {
  const { slug, moderator } = await createVald();
  const photoCount = store.photos.size;
  const image = await createImage();
  await send(slug, {}, image);
  await send(slug, {}, image);
  assert.equal(store.photos.size, photoCount + 2);
  const [first, second] = await listWaiting(slug, moderator);
  await review(moderator, first, "rejected");
  await review(moderator, second, "approved");
  await call(204, "POST", `/catches/${second.id}/remove`, { as: moderator });
  assert.equal(await db.pins.count({ where: { id: [first.id, second.id] } }), 0);
  assert.equal(store.photos.size, photoCount);
});

test("a catch that an old account owned is not deleted when it is removed", async () => {
  const { space, slug, moderator } = await createVald();
  const pin = await db.pins.create({
    name: "Gammel",
    date: "2020-07-01",
    speciesId: 1,
    weight: 3,
  });
  await db.catchShares.create({
    pinId: pin.id,
    spaceId: space.id,
    status: "approved",
    location: "exact",
  });
  const item = await call(200, "GET", `/catches/${pin.id}`, { as: moderator });
  assert.equal(item.isFromGuest, false);
  await call(204, "POST", `/catches/${pin.id}/remove`, { as: moderator });
  assert.ok(await db.pins.findByPk(pin.id));
  assert.equal((await call(200, "GET", `/spaces/${slug}/catches`)).catches.length, 0);
});

test("only an open vald that approves catches takes them without an account", async () => {
  for (const values of [
    { joinPolicy: "invite" },
    { joinPolicy: "request" },
    { needsApproval: false },
  ]) {
    const { slug } = await createVald(values);
    await send(slug, {}, undefined, 403);
    await call(403, "POST", `/spaces/${slug}/empty-days`, {
      body: { name: "Gjest", date: "2026-07-14", submissionId: newId() },
    });
  }
  const closed = await createVald({ status: "closed" });
  await send(closed.slug, {}, undefined, 404);
  const group = await db.spaces.create({
    type: "group",
    name: "Gruppe",
    slug: `gruppe-${++counter}`,
    joinPolicy: "open",
    needsApproval: true,
  });
  await send(group.slug, {}, undefined, 404);
});

test("a form without an account is checked like any other", async () => {
  const { slug, moderator } = await createVald();
  for (const values of [
    { name: "" },
    { sex: "x" },
    { origin: "x" },
    { weight: "" },
    { submissionId: "1" },
  ]) {
    await send(slug, values, undefined, 400);
  }
  await send(slug, {}, Buffer.from("<script>"), 400);
  assert.equal((await listWaiting(slug, moderator)).length, 0);
});

test("days without a catch are for those who approve, and count once", async () => {
  const { slug, member, moderator } = await createVald();
  const path = `/spaces/${slug}/empty-days`;
  const guest = { name: "Gjest", date: "2026-07-14", submissionId: newId() };
  await call(204, "POST", path, { body: guest });
  await call(204, "POST", path, { body: guest });
  const own = { name: "Medlem", date: getToday() };
  for (let i = 0; i < 2; i++) {
    await call(204, "POST", path, {
      as: member,
      body: { ...own, submissionId: newId() },
    });
  }
  await call(400, "POST", path, { body: { ...guest, name: "" } });
  await call(400, "POST", path, { body: { ...guest, date: "2999-01-01" } });

  await call(401, "GET", path);
  await call(403, "GET", path, { as: member });
  const { days } = await call(200, "GET", path, { as: moderator });
  assert.deepEqual(
    days.map(({ name, hasAccount }) => [name, hasAccount]),
    [
      ["Medlem", true],
      ["Gjest", false],
    ],
  );

  const other = await createVald();
  const guestDay = `${days[1].id}`;
  await call(403, "DELETE", `${path}/${guestDay}`, { as: member });
  await call(404, "DELETE", `/spaces/${other.slug}/empty-days/${guestDay}`, {
    as: other.moderator,
  });
  await call(204, "DELETE", `${path}/${guestDay}`, { as: moderator });
  assert.equal((await call(200, "GET", path, { as: moderator })).days.length, 1);
});

test("a member's catch replaces the day without one", async () => {
  const { slug, member, moderator } = await createVald();
  const path = `/spaces/${slug}/empty-days`;
  const day = { name: "Medlem", date: CATCH.date };
  const sendDay = (status) =>
    call(status, "POST", path, {
      as: member,
      body: { ...day, submissionId: newId() },
    });
  await sendDay(204);
  await call(201, "POST", `/spaces/${slug}/catches`, {
    as: member,
    form: { ...CATCH, submissionId: newId() },
  });
  assert.equal((await call(200, "GET", path, { as: moderator })).days.length, 0);
  await sendDay(409);
});

test("deleting the account leaves the day without the name", async () => {
  const { space, slug, member } = await createVald();
  await call(204, "POST", `/spaces/${slug}/empty-days`, {
    as: member,
    body: { name: "Medlem", date: "2026-07-14", submissionId: newId() },
  });
  const { deleteAccount } = require("../services/accountDeletionService");
  await deleteAccount(await db.users.findByPk(member.id));
  const [day] = await db.emptyDays.findAll({ where: { spaceId: space.id } });
  assert.deepEqual(
    [day.name, day.userId, day.submissionId, day.date],
    [null, null, null, "2026-07-14"],
  );
});
