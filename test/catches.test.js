// Shared catches: who sees which catch, photo and position, in a group and in a
// vald. Everything goes through the API, as the phone does it.
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const { once } = require("node:events");
const http = require("node:http");
const { after, before, beforeEach, test } = require("node:test");
const { createImage, startApp, usePhotoStore } = require("./helpers");
const { getToday } = require("../services/catchInput");
const { createSession } = require("../services/sessionService");

const POSITION = { latitude: "59.4812", longitude: "6.2534" };
const POSITION_TEXT = /59\.48|6\.25/;
const CATCH = {
  name: "Test Fisker",
  speciesId: "1",
  weight: "6,2",
  length: "84",
  date: "2026-07-14",
  bait: "flue",
  baitInfo: "",
  released: "",
  location: "exact",
  ...POSITION,
};

const store = usePhotoStore();
let app;
let db;
let counter = 0;

before(async () => {
  app = await startApp();
  db = app.db;
});

beforeEach(() => {
  store.isDown = false;
});

after(() => app?.stop());

async function createUser() {
  const name = `fisher${++counter}`;
  const user = await db.users.create({
    fullName: name,
    email: `${name}@example.com`,
    emailVerifiedAt: new Date(),
  });
  return { id: user.id, cookie: `token=${await createSession(user.id)}` };
}

// A space of its own for each test, with one person in each role and one who
// belongs to neither.
async function createSpace(type, values = {}) {
  const vald =
    type === "vald" &&
    (await db.vald.create({
      name: "Prøvevald",
      river: "Testelva",
      site: `prove-${++counter}`,
    }));
  const space = await db.spaces.create({
    type,
    name: type === "vald" ? "Prøvevald" : "Prøvegruppe",
    slug: vald ? vald.site : `gruppe-${++counter}`,
    joinPolicy: "invite",
    needsApproval: type === "vald",
    publicCatches: type === "vald",
    valdId: vald ? vald.id : null,
    ...values,
  });
  const people = { outsider: await createUser() };
  for (const [name, role] of [
    ["fisher", "member"],
    ["member", "member"],
    ["moderator", "moderator"],
    ["owner", "owner"],
  ]) {
    people[name] = await createUser();
    const membership = await db.memberships.create({
      spaceId: space.id,
      userId: people[name].id,
      role,
    });
    people[name].memberId = membership.id;
  }
  return { space, slug: space.slug, ...people };
}

async function call(method, path, { as, form, image, body } = {}) {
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
  return {
    status: response.status,
    text,
    body: text.startsWith("{") || text.startsWith("[") ? JSON.parse(text) : null,
    headers: response.headers,
  };
}

async function expect(status, method, path, options) {
  const response = await call(method, path, options);
  assert.equal(response.status, status, `${method} ${path}: ${response.text}`);
  return response.body;
}

const newId = () => crypto.randomBytes(16).toString("hex");

function submit(slug, as, values = {}, image) {
  return expect(201, "POST", `/spaces/${slug}/catches`, {
    as,
    form: { ...CATCH, submissionId: newId(), ...values },
    image,
  });
}

function edit(as, item, values = {}, status = 200) {
  return expect(status, "PATCH", `/catches/${item.id}`, {
    as,
    form: { ...CATCH, revision: item.revision, ...values },
  });
}

function review(as, item, status, note, expected = 204) {
  return expect(expected, "POST", `/catches/${item.id}/review`, {
    as,
    body: { status, revision: item.revision, note },
  });
}

async function listIds(slug, as, query = "") {
  const { catches } = await expect(200, "GET", `/spaces/${slug}/catches${query}`, {
    as,
  });
  return catches.map((item) => item.id);
}

async function canOpen(item, as) {
  const [page, photo] = await Promise.all([
    call("GET", `/catches/${item.id}`, { as }),
    call("GET", `/catches/${item.id}/photo?size=small`, { as }),
  ]);
  assert.equal(page.status, photo.status, "the catch and its photo differ");
  assert.ok([200, 404].includes(page.status));
  return page.status === 200;
}

for (const type of ["group", "vald"]) {
  test(`${type}: the right people see a catch, its photo and position`, async () => {
    const space = await createSpace(type, { publicCatches: false });
    const { slug, fisher, member, moderator, outsider } = space;
    const item = await submit(slug, fisher, {}, await createImage());
    assert.equal(item.status, type === "vald" ? "waiting" : "approved");

    if (type === "vald") {
      assert.equal(await canOpen(item, fisher), true);
      assert.equal(await canOpen(item, moderator), true);
      assert.equal(await canOpen(item, member), false);
      assert.deepEqual(await listIds(slug, member), []);
      await review(moderator, item, "approved");
    }

    const seen = await expect(200, "GET", `/catches/${item.id}`, { as: member });
    assert.deepEqual(seen.position, { latitude: 59.4812, longitude: 6.2534 });
    assert.equal(seen.weight, 6.2);
    assert.deepEqual(seen.can, {
      edit: false,
      delete: false,
      remove: false,
      review: false,
      return: false,
      report: true,
      block: true,
    });
    assert.deepEqual(await listIds(slug, member), [item.id]);
    assert.equal(await canOpen(item, member), true);

    // The same answer as for a catch that does not exist.
    const missing = await expect(404, "GET", "/catches/999999");
    for (const as of [outsider, undefined]) {
      assert.equal(await canOpen(item, as), false);
      assert.deepEqual(
        await expect(404, "GET", `/catches/${item.id}`, { as }),
        missing,
      );
      const list = await call("GET", `/spaces/${slug}/catches`, { as });
      assert.equal(list.status, type === "vald" ? 403 : 404);
      assert.doesNotMatch(list.text, POSITION_TEXT);
    }
    for (const [method, path] of [
      ["PATCH", ""],
      ["DELETE", ""],
      ["POST", "/remove"],
      ["POST", "/review"],
    ]) {
      const url = `/catches/${item.id}${path}`;
      const form = method === "PATCH" ? CATCH : undefined;
      const body = { status: "rejected", revision: 1 };
      await expect(404, method, url, { as: outsider, form, body });
      await expect(401, method, url, { form, body });
      await expect(403, method, url, { as: member, form, body });
    }
    await expect(type === "vald" ? 403 : 404, "POST", `/spaces/${slug}/catches`, {
      as: outsider,
      form: { ...CATCH, submissionId: newId() },
    });
  });

  test(`${type}: a hidden position is not sent to others`, async () => {
    const { slug, fisher, member, moderator, owner } = await createSpace(type);
    const item = await submit(slug, fisher, { location: "hidden" });
    if (type === "vald") await review(moderator, item, "approved");

    const paths = [
      `/catches/${item.id}`,
      `/spaces/${slug}/catches`,
      `/spaces/${slug}/catches?year=2026&speciesId=1&bait=flue&search=fisker`,
    ];
    for (const path of paths) {
      const answer = await call("GET", path, { as: member });
      assert.equal(answer.status, 200);
      assert.match(answer.text, /"location":"hidden","position":null/);
      assert.doesNotMatch(answer.text, POSITION_TEXT);
      const own = await call("GET", path, { as: fisher });
      assert.match(own.text, POSITION_TEXT);
      for (const as of [moderator, owner]) {
        const { text } = await call("GET", path, { as });
        assert.equal(POSITION_TEXT.test(text), type === "vald");
      }
    }
  });

  test(`${type}: leaving ends access both ways, except a vald's record`, async () => {
    const space = await createSpace(type, { publicCatches: false });
    const { slug, fisher, member, moderator, owner } = space;
    const kept = await submit(slug, fisher, {}, await createImage());
    if (type === "vald") await review(moderator, kept, "approved");
    const waiting = await submit(slug, fisher);
    const other = await submit(slug, moderator);
    if (type === "vald") await review(moderator, other, "approved");

    await expect(204, "DELETE", `/spaces/${slug}/members/${fisher.memberId}`, {
      as: owner,
    });
    assert.equal((await call("GET", `/catches/${other.id}`, { as: fisher })).status, 404);
    assert.deepEqual(
      await listIds(slug, member),
      type === "vald" ? [other.id, kept.id] : [other.id],
    );
    assert.equal(await canOpen(kept, member), type === "vald");

    // They still have both themselves.
    const own = await expect(200, "GET", "/catches", { as: fisher });
    assert.deepEqual(
      own.map((row) => [row.id, row.status]),
      [
        [waiting.id, null],
        [kept.id, type === "vald" ? "approved" : null],
      ],
    );
    assert.equal(await canOpen(kept, fisher), true);
    await edit(fisher, kept, {}, type === "vald" ? 403 : 200);
    await edit(fisher, waiting, { weight: "7" });
  });

  test(`${type}: a removed catch stays with the person who registered it`, async () => {
    const { slug, fisher, member, moderator } = await createSpace(type);
    const item = await submit(slug, fisher, {}, await createImage());
    if (type === "vald") await review(moderator, item, "approved");
    await expect(403, "DELETE", `/catches/${item.id}`, { as: moderator });
    await expect(204, "POST", `/catches/${item.id}/remove`, { as: moderator });
    for (const as of [member, moderator]) {
      assert.equal(await canOpen(item, as), false);
      assert.deepEqual(await listIds(slug, as), []);
    }
    assert.equal(await canOpen(item, fisher), true);
    const own = await expect(200, "GET", `/catches/${item.id}`, { as: fisher });
    assert.equal(own.space, null);

    const photos = store.photos.size;
    await expect(204, "DELETE", `/catches/${item.id}`, { as: fisher });
    assert.equal(store.photos.size, photos - 1);
    await expect(404, "GET", `/catches/${item.id}`, { as: fisher });
  });
}

test("a moderator in a group cannot approve or correct", async () => {
  const { slug, fisher, moderator } = await createSpace("group");
  const item = await submit(slug, fisher);
  await review(moderator, item, "rejected", "", 403);
  await edit(moderator, item, {}, 403);
});

test("an approved catch needs approval again when it is edited", async () => {
  const { slug, fisher, member, moderator } = await createSpace("vald");
  const item = await submit(slug, fisher);
  await review(member, item, "approved", "", 404);
  await review(fisher, item, "approved", "", 403);
  await review(moderator, item, "approved");

  const edited = await edit(fisher, item, { weight: "9,9", location: "hidden" });
  assert.equal(edited.status, "waiting");
  assert.deepEqual(await listIds(slug, member), []);
  // Approving the version from before the edit does nothing.
  await review(moderator, item, "approved", "", 409);
  await review(moderator, edited, "returned", "Hvor lang var den?");
  const own = await expect(200, "GET", `/catches/${item.id}`, { as: fisher });
  assert.equal(own.reviewNote, "Hvor lang var den?");
  assert.deepEqual(await listIds(slug, fisher), [item.id]);

  const again = await edit(fisher, own);
  assert.equal(again.reviewNote, null);
  await review(moderator, again, "approved");
  assert.deepEqual(await listIds(slug, member), [item.id]);
  await edit(fisher, item, {}, 409);
});

test("a moderator's correction cannot reveal a hidden position", async () => {
  const { slug, fisher, member, moderator } = await createSpace("vald");
  const item = await submit(slug, fisher, { location: "hidden" });
  const fixed = await edit(moderator, item, { weight: "5", location: "exact" });
  assert.equal(fixed.weight, 5);
  assert.equal(fixed.status, "waiting");
  await review(moderator, fixed, "approved");
  const seen = await expect(200, "GET", `/catches/${item.id}`, { as: member });
  assert.equal(seen.position, null);
});

test("the approval queue is only for those who approve there", async () => {
  const first = await createSpace("vald");
  const second = await createSpace("vald");
  const item = await submit(first.slug, first.fisher);
  const path = `/spaces/${first.slug}/waiting`;
  const queue = await expect(200, "GET", path, { as: first.moderator });
  assert.deepEqual(
    queue.map((row) => row.id),
    [item.id],
  );
  const space = await expect(200, "GET", `/spaces/${first.slug}`, {
    as: first.moderator,
  });
  assert.equal(space.waitingCount, 1);
  await expect(403, "GET", path, { as: first.member });
  await expect(403, "GET", path, { as: second.owner });
  await expect(401, "GET", path);
  await review(second.owner, item, "approved", "", 404);
});

test("public catches in a vald are open, without the hidden position", async () => {
  const { slug, fisher, moderator } = await createSpace("vald");
  const image = await createImage();
  const shown = await submit(slug, fisher, {}, image);
  const hidden = await submit(slug, fisher, { location: "hidden" }, image);
  const waiting = await submit(slug, fisher, {}, image);
  await review(moderator, shown, "approved");
  await review(moderator, hidden, "approved");
  assert.deepEqual((await listIds(slug)).sort(), [shown.id, hidden.id].sort());
  assert.equal(await canOpen(hidden), true);
  assert.equal(await canOpen(waiting), false);

  // The old pages say the same.
  const old = async (path) => {
    const response = await fetch(`${app.base}/s/${slug}${path}`);
    return { status: response.status, text: await response.text() };
  };
  const rows = JSON.parse((await old("/pins")).text);
  assert.deepEqual(
    rows.map((row) => [row.id, row.latitude]).sort((a, b) => a[0] - b[0]),
    [
      [shown.id, 59.4812],
      [hidden.id, null],
    ],
  );
  assert.doesNotMatch(JSON.stringify(rows), /userId|submissionId|storageId/);
  const page = await old(`/pin/${hidden.id}`);
  assert.equal(page.status, 200);
  assert.doesNotMatch(page.text, POSITION_TEXT);
  assert.doesNotMatch(page.text, /userId|submissionId/);
  assert.equal((await old(`/pin/${waiting.id}`)).status, 404);
  // An earlier version of the app reads these, and would show the position.
  const pin = await db.pins.findByPk(hidden.id);
  assert.deepEqual([pin.valdId, pin.published], [null, false]);

  await db.spaces.update({ publicCatches: false }, { where: { slug } });
  await expect(403, "GET", `/spaces/${slug}/catches`);
  assert.equal(await canOpen(shown), false);
  assert.deepEqual(JSON.parse((await old("/pins")).text), []);
  assert.equal((await old(`/pin/${shown.id}`)).status, 404);
});

test("a group cannot be made public by its setting alone", async () => {
  const { slug, fisher, outsider } = await createSpace("group", {
    publicCatches: true,
  });
  const item = await submit(slug, fisher, {}, await createImage());
  for (const as of [undefined, outsider]) {
    await expect(404, "GET", `/spaces/${slug}/catches`, { as });
    assert.equal(await canOpen(item, as), false);
  }
});

test("a person in two places sees each under its own rules", async () => {
  const group = await createSpace("group");
  const vald = await createSpace("vald");
  // A moderator in the vald is an ordinary member in the group.
  await db.memberships.create({
    spaceId: group.space.id,
    userId: vald.moderator.id,
  });
  const hidden = { location: "hidden" };
  const inGroup = await submit(group.slug, group.fisher, hidden);
  const inVald = await submit(vald.slug, vald.fisher, hidden);
  const read = async ({ id }) =>
    (await expect(200, "GET", `/catches/${id}`, { as: vald.moderator })).position;
  assert.equal(await read(inGroup), null);
  assert.notEqual(await read(inVald), null);
});

test("someone waiting to join sees no catches", async () => {
  const { space, slug, fisher, outsider } = await createSpace("group");
  const item = await submit(slug, fisher, {}, await createImage());
  await db.memberships.create({
    spaceId: space.id,
    userId: outsider.id,
    status: "waiting",
  });
  await expect(403, "GET", `/spaces/${slug}/catches`, { as: outsider });
  assert.equal(await canOpen(item, outsider), false);
  const page = await expect(200, "GET", `/spaces/${slug}`, { as: outsider });
  assert.equal(page.area, null);
  assert.equal(page.memberCount, undefined);
});

test("search and filters", async () => {
  const { slug, fisher, member } = await createSpace("group");
  const add = (values) => submit(slug, fisher, values).then((item) => item.id);
  const a = await add({ name: "Kari", date: "2024-06-01", speciesId: "3" });
  const b = await add({ name: "Ola 100%", date: "2025-08-01", bait: "" });
  const c = await add({ name: "Per", baitInfo: "Rød maur", bait: "sluk" });
  const list = (query) => listIds(slug, member, query);
  assert.deepEqual(await list(""), [c, b, a]);
  assert.deepEqual(await list("?year=2025"), [b]);
  assert.deepEqual(await list("?speciesId=3"), [a]);
  assert.deepEqual(await list("?bait=other"), [b]);
  assert.deepEqual(await list("?bait=sluk&year=2026"), [c]);
  assert.deepEqual(await list("?search=maur"), [c]);
  assert.deepEqual(await list(`?search=${encodeURIComponent("100%")}`), [b]);
  assert.deepEqual(await list("?search=_"), []);
  assert.deepEqual(await list("?year[]=2025&bait[a]=1"), [c, b, a]);
  const { years, species } = await expect(200, "GET", `/spaces/${slug}/catches`, {
    as: member,
  });
  assert.deepEqual(years, [2026, 2025, 2024]);
  assert.deepEqual(
    species.map((row) => row.name),
    ["Laks", "Sjøørret"],
  );
});

test("the form is checked", async () => {
  const { slug, fisher } = await createSpace("group");
  const count = await db.pins.count();
  const tomorrow = getToday(new Date(Date.now() + 36 * 60 * 60 * 1000));
  for (const values of [
    { name: " " },
    { speciesId: "999" },
    { weight: "", length: "" },
    { weight: "tung" },
    { weight: "-1" },
    { weight: "101" },
    { length: "9999" },
    { date: "2026-02-30" },
    { date: tomorrow },
    { bait: "dynamitt" },
    { latitude: "91" },
    { longitude: "" },
    { location: "" },
    { location: "public" },
    { submissionId: "1" },
  ]) {
    const response = await call("POST", `/spaces/${slug}/catches`, {
      as: fisher,
      form: { ...CATCH, submissionId: newId(), ...values },
    });
    assert.equal(response.status, 400, JSON.stringify(values));
    assert.ok(response.body.error.message);
  }
  assert.equal(await db.pins.count(), count);

  const bare = await submit(slug, fisher, {
    weight: "",
    bait: "",
    latitude: "",
    longitude: "",
    location: "",
    released: "true",
    userId: "1",
    status: "approved",
    published: "true",
  });
  assert.equal(bare.location, "none");
  assert.equal(bare.weight, null);
  assert.equal(bare.released, true);
  assert.equal(bare.isMine, true);
});

test("the answer says which fields are wrong", async () => {
  const { slug, fisher } = await createSpace("group");
  const response = await call("POST", `/spaces/${slug}/catches`, {
    as: fisher,
    form: { ...CATCH, submissionId: newId(), weight: "fem", name: "" },
  });
  assert.equal(response.status, 400);
  assert.deepEqual(Object.keys(response.body.error.fields).sort(), [
    "name",
    "weight",
  ]);
  assert.match(response.body.error.fields.weight, /Vekten/);
});

test("a person is told how many of their catches must be corrected", async () => {
  const { slug, fisher, member, moderator } = await createSpace("vald");
  const getCount = async (as) =>
    (await call("GET", "/me", { as })).body.returnedCount;
  const item = await submit(slug, fisher);
  await submit(slug, fisher);
  assert.equal(await getCount(fisher), 0);

  await expect(204, "POST", `/catches/${item.id}/review`, {
    as: moderator,
    body: { status: "returned", revision: item.revision, note: "Lengde?" },
  });
  assert.equal(await getCount(fisher), 1);
  assert.equal(await getCount(member), 0);
  assert.equal(await getCount(moderator), 0);

  // Nothing to do about it in a place they have left.
  const membership = await db.memberships.findByPk(fisher.memberId);
  await membership.destroy();
  assert.equal(await getCount(fisher), 0);
  await db.memberships.create({
    spaceId: membership.spaceId,
    userId: fisher.id,
  });
  assert.equal(await getCount(fisher), 1);

  await expect(200, "PATCH", `/catches/${item.id}`, {
    as: fisher,
    form: { ...CATCH, revision: String(item.revision) },
  });
  assert.equal(await getCount(fisher), 0);
});

test("sending the same form again does not add another catch", async () => {
  const { slug, fisher, member } = await createSpace("vald");
  const other = await createSpace("group");
  await db.memberships.create({ spaceId: other.space.id, userId: fisher.id });
  const image = await createImage();
  const submissionId = newId();
  const [first, second] = await Promise.all([
    submit(slug, fisher, { submissionId }, image),
    submit(slug, fisher, { submissionId }, image),
  ]);
  assert.equal(first.id, second.id);
  assert.equal(await db.pins.count({ where: { submissionId } }), 1);
  assert.equal(
    await db.catchPhotos.count({ where: { pinId: first.id } }),
    1,
  );

  // Changed before it was sent again, and to another place.
  const third = await submit(slug, fisher, { submissionId, weight: "8" }, image);
  assert.equal(third.id, first.id);
  assert.equal(third.weight, 8);
  await expect(409, "POST", `/spaces/${other.slug}/catches`, {
    as: fisher,
    form: { ...CATCH, submissionId },
  });
  // Someone else's number means nothing.
  const theirs = await submit(slug, member, { submissionId });
  assert.notEqual(theirs.id, first.id);
});

test("photos are cleaned, shrunk, replaced and removed", async () => {
  const sharp = require("sharp");
  const { slug, fisher } = await createSpace("group");
  const original = await createImage("jpeg", { width: 2400, height: 1200 });
  assert.ok((await sharp(original).metadata()).exif);
  const item = await submit(slug, fisher, {}, original);
  const read = async (path) => {
    const response = await fetch(app.base + path, {
      headers: { cookie: fisher.cookie },
    });
    return { response, buffer: Buffer.from(await response.arrayBuffer()) };
  };
  const { response, buffer } = await read(item.photo);
  const metadata = await sharp(buffer).metadata();
  assert.equal(metadata.width, 1600);
  assert.equal(metadata.exif, undefined);
  assert.equal(response.headers.get("cache-control"), "private, no-cache");

  // An unchanged photo is not sent again, but access is still checked.
  // (fetch would ask for a fresh copy here, which browsers do not.)
  const again = async (as) => {
    const headers = {
      ...(as && { cookie: as.cookie }),
      "if-none-match": response.headers.get("etag"),
    };
    const request = http.get(app.base + item.photo, { headers });
    const [answer] = await once(request, "response");
    answer.resume();
    return answer.statusCode;
  };
  assert.equal(await again(fisher), 304);
  assert.equal(await again(undefined), 404);

  const before = new Set(store.photos.keys());
  const replaced = await expect(200, "PATCH", `/catches/${item.id}`, {
    as: fisher,
    form: { ...CATCH, revision: item.revision },
    image: await createImage("png"),
  });
  assert.notEqual(replaced.photo, item.photo);
  assert.equal(store.photos.size, before.size);
  const without = await edit(fisher, replaced, { removePhoto: "true" });
  assert.equal(without.photo, null);
  assert.equal(store.photos.size, before.size - 1);
});

test("a bad or failed photo saves nothing", async () => {
  const { slug, fisher } = await createSpace("group");
  const count = await db.pins.count();
  const send = async (image) => {
    const { status, body } = await call("POST", `/spaces/${slug}/catches`, {
      as: fisher,
      form: { ...CATCH, submissionId: newId() },
      image,
    });
    return [status, body.error.code];
  };
  assert.deepEqual(await send(Buffer.from("text")), [400, "invalid_photo"]);
  const broken = Buffer.from("ffd8ffe000104a464946", "hex");
  assert.deepEqual(await send(broken), [400, "invalid_photo"]);
  assert.deepEqual(
    await send(Buffer.concat([broken, Buffer.alloc(4 * 1024 * 1024)])),
    [400, "invalid_photo"],
  );
  store.isDown = true;
  assert.deepEqual(await send(await createImage()), [502, "photo_failed"]);
  assert.equal(await db.pins.count(), count);
});

test("someone removed while sending does not get the catch in", async () => {
  const { slug, fisher, owner } = await createSpace("group");
  const save = store.save;
  // Removed after the first check, while the photo is on its way.
  store.save = async (...args) => {
    await save(...args);
    await expect(204, "DELETE", `/spaces/${slug}/members/${fisher.memberId}`, {
      as: owner,
    });
  };
  const photos = store.photos.size;
  try {
    await expect(404, "POST", `/spaces/${slug}/catches`, {
      as: fisher,
      form: { ...CATCH, submissionId: newId() },
      image: await createImage(),
    });
  } finally {
    store.save = save;
  }
  assert.equal(await db.pins.count({ where: { userId: fisher.id } }), 0);
  assert.equal(store.photos.size, photos);
});

test("a catch sent to the previous version turns up in the queue", async () => {
  const { space, slug, fisher, moderator } = await createSpace("vald");
  const pin = await db.pins.create({
    name: "Fra før",
    weight: 3,
    published: false,
    userId: fisher.id,
    valdId: space.valdId,
  });
  const queue = await expect(200, "GET", `/spaces/${slug}/waiting`, {
    as: moderator,
  });
  assert.deepEqual(
    queue.map((row) => row.id),
    [pin.id],
  );
});

test("changes others make to a catch are recorded, without its position", async () => {
  const { space, slug, fisher, moderator } = await createSpace("vald");
  const item = await submit(slug, fisher);
  const fixed = await edit(moderator, item, { weight: "5" });
  await review(moderator, fixed, "approved");
  await expect(204, "POST", `/catches/${item.id}/remove`, { as: moderator });
  const log = await db.auditLog.findAll({
    where: { spaceId: space.id },
    order: ["id"],
  });
  assert.deepEqual(
    log.map((row) => [row.action, row.actorId, row.targetUserId]),
    ["catch.corrected", "catch.reviewed", "catch.removed"].map((action) => [
      action,
      moderator.id,
      fisher.id,
    ]),
  );
  assert.doesNotMatch(JSON.stringify(log), POSITION_TEXT);
});

for (const type of ["group", "vald"]) {
  test(`${type}: the season overview counts only approved catches`, async () => {
    const space = await createSpace(type, { publicCatches: false });
    const { slug, fisher, member, moderator, outsider } = space;
    const add = async (values) => {
      const item = await submit(slug, fisher, values);
      if (type === "vald") await review(moderator, item, "approved");
      return item;
    };
    await add({ weight: "4", released: "true", location: "hidden" });
    await add({ weight: "6", released: "false" });
    await add({ weight: "", released: "true" });
    await add({ weight: "2,5", speciesId: "3" });
    await add({ weight: "9", date: "2025-06-20" });
    if (type === "vald") {
      await submit(slug, fisher, { weight: "50" });
      const rejected = await submit(slug, fisher, { weight: "60" });
      await review(moderator, rejected, "rejected");
    }

    const path = `/spaces/${slug}/seasons`;
    const expected = [
      [2026, "Laks", 3, 2, 10, 2],
      [2026, "Sjøørret", 1, 1, 2.5, 0],
      [2025, "Laks", 1, 1, 9, 0],
    ];
    // The person whose catches wait sees the same totals as everyone else.
    for (const as of [member, fisher, moderator]) {
      const answer = await call("GET", path, { as });
      assert.deepEqual(
        answer.body.map((row) => [
          row.year,
          row.speciesName,
          row.count,
          row.weighed,
          row.weight,
          row.released,
        ]),
        expected,
      );
      assert.doesNotMatch(answer.text, POSITION_TEXT);
      assert.doesNotMatch(answer.text, /Fisker/);
    }
    await expect(type === "vald" ? 403 : 404, "GET", path, { as: outsider });
    await expect(401, "GET", path);
  });
}

test("the catch list can be downloaded by an admin, and is logged", async () => {
  const { space, slug, fisher, member, moderator, owner, outsider } =
    await createSpace("vald");
  const shown = await submit(slug, fisher, {
    name: '=HYPERLINK("x";"y")',
    baitInfo: "Rød; liten",
    released: "true",
    sex: "female",
    origin: "wild",
  });
  const hidden = await submit(slug, fisher, {
    date: "2025-07-01",
    location: "hidden",
    latitude: "59.4777",
    longitude: "6.2666",
  });
  await review(moderator, shown, "approved");
  await review(moderator, hidden, "approved");
  await submit(slug, fisher, { name: "Venter" });

  const path = `/spaces/${slug}/export`;
  const read = async (body) => {
    const response = await call("POST", path, { as: owner, body });
    assert.equal(response.status, 200);
    assert.match(response.headers.get("content-type"), /^text\/csv; charset=utf-8/);
    return response.text.replace("\uFEFF", "").trimEnd().split("\r\n");
  };
  assert.deepEqual(await read({}), [
    "Dato;Fisker;Art;Kjønn;Type;Vekt (kg);Lengde (cm);Agn;Mer om agnet;Sluppet ut;Sted;Breddegrad;Lengdegrad",
    "2025-07-01;Test Fisker;Laks;;;6,2;84;Flue;;;Skjult;;",
    `2026-07-14;"'=HYPERLINK(""x"";""y"")";Laks;Hunn;Vill;6,2;84;Flue;"Rød; liten";Ja;Vist;59,4812;6,2534`,
  ]);
  const complete = await read({ year: 2025, withHidden: true });
  assert.equal(complete.length, 2);
  assert.match(complete[1], /Skjult;59,4777;6,2666$/);

  for (const as of [member, moderator, outsider]) {
    await expect(403, "POST", path, { as, body: {} });
  }
  await expect(401, "POST", path, { body: {} });
  const log = await db.auditLog.findAll({
    where: { spaceId: space.id, action: "catches.exported" },
    order: [["id", "ASC"]],
  });
  assert.deepEqual(
    log.map((row) => [row.actorId, row.details]),
    [
      [owner.id, { count: 2, year: null, withHidden: false }],
      [owner.id, { count: 1, year: 2025, withHidden: true }],
    ],
  );

  const group = await createSpace("group");
  await expect(403, "POST", `/spaces/${group.slug}/export`, {
    as: group.owner,
    body: {},
  });
});

test("an admin changes the vald's settings, but never its address", async () => {
  const { slug, fisher, member, moderator, owner, outsider } =
    await createSpace("vald");
  const old = await submit(slug, fisher, { speciesId: "2" });
  const path = `/spaces/${slug}/settings`;
  const area = { southwest: [59.1, 6.1], northeast: [59.2, 6.3] };
  const changed = await expect(200, "PATCH", path, {
    as: owner,
    body: {
      name: " Nytt navn ",
      slug: "ny-adresse",
      publicCatches: false,
      area,
      rules: "Kvote: 1 laks\nFiske 06–24",
      species: ["laks", "Pukkellaks", "Pukkellaks"],
    },
  });
  assert.equal(changed.slug, slug);
  assert.equal(changed.publicCatches, true);
  assert.equal(changed.name, "Nytt navn");
  assert.deepEqual(changed.species.map((row) => row.name), ["Laks", "Pukkellaks"]);

  // Anyone may read a vald's rules before joining.
  const seen = await expect(200, "GET", `/spaces/${slug}`);
  assert.equal(seen.rules, "Kvote: 1 laks\nFiske 06–24");
  assert.deepEqual(seen.area, area);

  // The new species is only for this vald, and the others cannot be used here.
  const pukkellaks = changed.species[1].id;
  await submit(slug, fisher, { speciesId: String(pukkellaks) });
  await expect(400, "POST", `/spaces/${slug}/catches`, {
    as: fisher,
    form: { ...CATCH, speciesId: "2", submissionId: newId() },
  });
  await edit(fisher, old, { speciesId: "2", weight: "3" });
  const other = await createSpace("group");
  const { species } = await expect(200, "GET", `/spaces/${other.slug}`, {
    as: other.member,
  });
  assert.equal(species.length, 3);
  await expect(400, "POST", `/spaces/${other.slug}/catches`, {
    as: other.member,
    form: { ...CATCH, speciesId: String(pukkellaks), submissionId: newId() },
  });

  // What is not sent stays as it is.
  const partly = await expect(200, "PATCH", path, {
    as: owner,
    body: { area: null, rules: "" },
  });
  assert.deepEqual(
    [partly.name, partly.area, partly.rules, partly.species.length],
    ["Nytt navn", null, null, 2],
  );

  for (const body of [
    { name: "x" },
    { rules: 5 },
    { rules: "x".repeat(5001) },
    { area: {} },
    { area: { southwest: [59.2, 6.3], northeast: [59.1, 6.1] } },
    { area: { southwest: [1, 1], northeast: [59, 60] } },
    { area: { southwest: ["59", 6], northeast: [59.1, 6.1] } },
    { species: [] },
    { species: "Laks" },
    { species: ["<b>"] },
  ]) {
    await expect(400, "PATCH", path, { as: owner, body });
  }
  for (const as of [member, moderator, outsider]) {
    await expect(403, "PATCH", path, { as, body: { name: "Kapret" } });
  }
  await expect(401, "PATCH", path, { body: { name: "Kapret" } });
  await expect(403, "PATCH", `/spaces/${other.slug}/settings`, {
    as: other.owner,
    body: { name: "Kapret" },
  });
  assert.equal((await expect(200, "GET", `/spaces/${slug}`)).name, "Nytt navn");
});

test("a space after an old name is not shown", async () => {
  const { slug, fisher, member } = await createSpace("group");
  const item = await submit(slug, fisher);
  await db.pins.update({ name: "Test Fisker " }, { where: { id: item.id } });
  const list = await expect(200, "GET", `/spaces/${slug}/catches`, { as: member });
  assert.equal(list.catches[0].name, "Test Fisker");
});
