// Downloading and deleting an account.
const assert = require("node:assert/strict");
const { after, before, beforeEach, test } = require("node:test");
const { strFromU8, unzipSync } = require("fflate");
const { PASSWORD, createImage, startApp, usePhotoStore } = require("./helpers");
const AuthService = require("../services/authService");
const {
  deleteAccount,
  removePendingPhotos,
} = require("../services/accountDeletionService");
const { createSession } = require("../services/sessionService");
const { run } = require("../scripts/delete-account");

const OLD_PHOTO =
  "https://res.cloudinary.com/test/image/upload/v1/folder/old%20one.jpg";
const store = usePhotoStore();
const authService = new AuthService();
let app;
let db;
let counter = 0;

before(async () => {
  app = await startApp();
  db = app.db;
});

beforeEach(async () => {
  store.isDown = false;
  store.photos.clear();
  await db.photoRemovals.destroy({ where: {} });
});

after(() => app?.stop());

async function createUser(values = {}) {
  const name = `Fisker Etternavn${++counter}`;
  const user = await authService.registerUser({
    fullName: name,
    email: `account${counter}@example.com`,
    password: PASSWORD,
  });
  await user.update({ emailVerifiedAt: new Date(), ...values });
  return { ...user.get(), cookie: `token=${await createSession(user.id)}` };
}

function createSpace(type, values = {}) {
  const slug = `${type}-${++counter}`;
  return db.spaces.create({
    type,
    name: `Sted ${counter}`,
    slug,
    joinPolicy: "invite",
    needsApproval: type === "vald",
    publicCatches: type === "vald",
    ...values,
  });
}

const join = (space, user, role = "member") =>
  db.memberships.create({ spaceId: space.id, userId: user.id, role });

async function addCatch(user, space, values = {}) {
  const { status = "approved", location = "exact", photo, ...pin } = values;
  const created = await db.pins.create({
    name: user.fullName,
    latitude: 59.4812,
    longitude: 6.2534,
    weight: 5.5,
    length: 80,
    bait: "flue",
    baitInfo: "Egen flue",
    date: "2026-07-14",
    speciesId: 1,
    userId: user.id,
    ...pin,
  });
  await db.catchShares.create({
    pinId: created.id,
    spaceId: space.id,
    status,
    location,
    reviewNote: "Hei der",
  });
  if (photo) {
    store.photos.set(photo, await createImage());
    await db.catchPhotos.create({ pinId: created.id, storageId: photo });
  }
  return created;
}

function call(method, path, { as, body } = {}) {
  return fetch(`${app.base}/api/v1${path}`, {
    method,
    headers: {
      ...(as && { cookie: as.cookie }),
      ...(body && { "content-type": "application/json" }),
    },
    body: body && JSON.stringify(body),
  });
}

async function expect(status, ...request) {
  const response = await call(...request);
  const text = await response.text();
  assert.equal(response.status, status, `${request[0]} ${request[1]}: ${text}`);
  return text ? JSON.parse(text) : undefined;
}

const remove = (as, password = PASSWORD) =>
  call("POST", "/me/delete", { as, body: { password } });

// Every row in the database, as text.
async function readEverything() {
  const [tables] = await db.sequelize.query("SHOW TABLES");
  const rows = await Promise.all(
    tables.map((table) =>
      db.sequelize.query(`SELECT * FROM \`${Object.values(table)[0]}\``),
    ),
  );
  return JSON.stringify(rows.map(([found]) => found));
}

test("deleting an account keeps only a vald's approved catches, without the person", async () => {
  const user = await createUser({ phone: "99887766", username: "etnavn1" });
  const vald = await createSpace("vald");
  const group = await createSpace("group");
  const owner = await createUser();
  for (const space of [vald, group]) {
    await join(space, owner, "owner");
    await join(space, user);
  }
  const shown = await addCatch(user, vald, { photo: "catches/a" });
  const hidden = await addCatch(user, vald, { location: "hidden" });
  const gone = [
    await addCatch(user, vald, { status: "waiting", photo: "catches/b" }),
    await addCatch(user, vald, { status: "rejected" }),
    await addCatch(user, group, { photo: "catches/c" }),
  ];
  const others = await addCatch(owner, vald, { photo: "catches/d" });
  const session = await db.sessions.count({ where: { userId: user.id } });
  assert.equal(session, 1);

  assert.deepEqual(await expect(200, "GET", "/me/deletion", { as: user }), {
    needsLeader: [],
    emptyGroups: [],
    deletedCatches: 3,
    keptCatches: 2,
  });
  const response = await remove(user);
  assert.equal(response.status, 204);
  assert.match(response.headers.getSetCookie()[0], /^token=;/);
  await expect(401, "GET", "/me", { as: user });
  await expect(401, "POST", "/auth/login", {
    body: { email: user.email, password: PASSWORD },
  });

  for (const pin of gone) {
    assert.equal(await db.pins.findByPk(pin.id), null);
  }
  const list = await expect(200, "GET", `/spaces/${vald.slug}/catches`);
  const read = (id) => list.catches.find((item) => item.id === id);
  assert.equal(list.catches.length, 3);
  assert.equal(read(shown.id).name, null);
  assert.equal(read(shown.id).photo, null);
  assert.equal(read(shown.id).weight, 5.5);
  assert.equal(read(shown.id).position.latitude, 59.4812);
  assert.equal(read(hidden.id).location, "none");
  assert.equal((await db.pins.findByPk(hidden.id)).latitude, null);
  assert.equal(read(others.id).name, owner.fullName);
  assert.deepEqual([...store.photos.keys()], ["catches/d"]);

  const everything = await readEverything();
  for (const trace of [user.fullName, user.email, "99887766", "etnavn1"]) {
    assert.ok(!everything.includes(trace), trace);
  }
  // The same address can be used for a new account.
  await authService.registerUser({
    fullName: "Ny Person",
    email: user.email,
    password: PASSWORD,
  });

  // Correcting the catch does not require writing a name back.
  const form = new FormData();
  const values = {
    name: "",
    speciesId: "1",
    weight: "6",
    length: "80",
    date: "2026-07-14",
    location: "exact",
    latitude: "59.4812",
    longitude: "6.2534",
    revision: "1",
  };
  Object.entries(values).forEach(([key, value]) => form.append(key, value));
  const corrected = await fetch(`${app.base}/api/v1/catches/${shown.id}`, {
    method: "PATCH",
    headers: { cookie: owner.cookie },
    body: form,
  });
  assert.equal(corrected.status, 200, await corrected.text());
});

test("deleting needs a login and the right password", async () => {
  const user = await createUser();
  await expect(401, "POST", "/me/delete", { body: { password: PASSWORD } });
  await expect(401, "GET", "/me/deletion");
  for (const password of ["wrong-password", "", undefined, null, {}]) {
    assert.equal((await remove(user, password ?? "")).status, 400);
    await expect(400, "POST", "/me/delete", { as: user, body: { password } });
  }
  assert.ok(await db.users.findByPk(user.id));
});

test("a place with other people always keeps a leader", async () => {
  const [first, second, member] = [
    await createUser(),
    await createUser(),
    await createUser(),
  ];
  const vald = await createSpace("vald");
  await join(vald, first, "admin"); // As after the move: admins, but no owner.
  await join(vald, member);
  const alone = await createSpace("group");
  await join(alone, first, "owner");
  const preview = await expect(200, "GET", "/me/deletion", { as: first });
  assert.deepEqual(
    preview.needsLeader.map(({ slug }) => slug),
    [vald.slug],
  );
  assert.deepEqual(
    preview.emptyGroups.map(({ slug }) => slug),
    [alone.slug],
  );
  const refused = await remove(first);
  assert.equal(refused.status, 409);
  assert.match(await refused.text(), new RegExp(vald.name));
  assert.ok(await db.users.findByPk(first.id));

  // Both leaders delete their accounts at the same time. One stays.
  await join(vald, second, "admin");
  const results = await Promise.all([remove(first), remove(second)]);
  const statuses = results.map(({ status }) => status);
  assert.equal(statuses.filter((status) => status === 204).length, 1);
  assert.equal(
    await db.memberships.count({ where: { spaceId: vald.id, role: "admin" } }),
    1,
  );
  if (statuses[0] === 204) {
    assert.equal(await db.spaces.findByPk(alone.id), null);
  }
});

test("photos that cannot be removed now are removed later", async () => {
  const user = await createUser();
  const other = await createUser();
  const vald = await createSpace("vald");
  await addCatch(user, vald, { photo: "catches/late" });
  await addCatch(user, vald, { image: OLD_PHOTO });
  await addCatch(user, vald, { image: "/images/oldest.jpg" });
  await addCatch(user, vald, { image: `${OLD_PHOTO}?shared` });
  await addCatch(other, vald, { image: `${OLD_PHOTO}?shared` });

  const removed = [];
  const realRemove = store.remove;
  store.remove = async (id, type) => {
    if (store.isDown) throw new Error("down");
    removed.push([id, type]);
  };
  try {
    store.isDown = true;
    await deleteAccount(await db.users.findByPk(user.id));
    assert.equal(await db.photoRemovals.count(), 3);
    store.isDown = false;
    await removePendingPhotos();
  } finally {
    store.remove = realRemove;
  }
  assert.deepEqual(removed, [
    ["catches/late", undefined],
    ["folder/old one", "upload"],
  ]);
  // This one is a file in the source code, so a person has to remove it.
  const left = await db.photoRemovals.findAll();
  assert.deepEqual(
    left.map(({ source }) => source),
    ["/images/oldest.jpg"],
  );
});

test("the download holds everything about the person and nothing about others", async () => {
  const user = await createUser({ phone: "99887766" });
  const moderator = await createUser();
  const vald = await createSpace("vald");
  await join(vald, user);
  await join(vald, moderator, "owner");
  const hidden = await addCatch(user, vald, {
    location: "hidden",
    photo: "catches/mine",
  });
  const broken = await addCatch(user, vald, { status: "returned" });
  await db.catchPhotos.create({ pinId: broken.id, storageId: "catches/none" });
  const realRead = store.read;
  store.read = async (id) => {
    if (!store.photos.has(id)) throw new Error("gone");
    return store.photos.get(id);
  };
  await addCatch(moderator, vald, { photo: "catches/theirs" });
  await db.auditLog.create({
    action: "catch.reviewed",
    spaceId: vald.id,
    actorId: moderator.id,
    targetUserId: user.id,
  });

  await expect(401, "POST", "/me/download");
  const response = await call("POST", "/me/download", { as: user });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("content-type"), "application/zip");
  const files = unzipSync(new Uint8Array(await response.arrayBuffer()));
  store.read = realRead;
  assert.deepEqual(Object.keys(files).sort(), [
    `bilder/${hidden.id}.jpg`,
    "fangster.csv",
    "konto.json",
  ]);
  assert.ok(
    store.photos
      .get("catches/mine")
      .equals(Buffer.from(files[`bilder/${hidden.id}.jpg`])),
  );
  const text = strFromU8(files["konto.json"]);
  const data = JSON.parse(text);
  assert.equal(data.konto.epost, user.email);
  assert.equal(data.konto.telefon, "99887766");
  assert.equal(data.grupperOgVald[0].navn, vald.name);
  assert.equal(data.innlogginger.length, 1);
  assert.equal(data.logg[0].gjortAv, "en annen");
  const catches = new Map(data.fangster.map((item) => [item.nummer, item]));
  assert.equal(catches.size, 2);
  assert.equal(catches.get(hidden.id).breddegrad, 59.4812);
  assert.equal(catches.get(broken.id).beskjedFraDenSomGodkjenner, "Hei der");
  assert.match(catches.get(broken.id).bilde, /kunne ikke hentes/);
  assert.equal(strFromU8(files["fangster.csv"]).trim().split("\r\n").length, 3);
  for (const secret of [moderator.fullName, moderator.email, "$2b$", "token"]) {
    assert.ok(!text.includes(secret), secret);
  }
});

test("the script shows the plan first, and deletes with --apply", async () => {
  const user = await createUser();
  const plan = await run({ email: user.email });
  assert.equal(plan.deletedCatches, 0);
  assert.ok(await db.users.findByPk(user.id));
  await run({ id: String(user.id), apply: true });
  assert.equal(await db.users.findByPk(user.id), null);
  const row = await db.auditLog.findOne({
    where: { action: "account.deleted" },
    order: [["id", "DESC"]],
  });
  assert.equal(row.details.userId, user.id);
  await assert.rejects(run({ id: String(user.id) }), /no such account/);
  await assert.rejects(run({}), /either/);
});
