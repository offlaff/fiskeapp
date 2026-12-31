// Reporting, hiding after a report, and blocking, through the API.
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const { after, before, beforeEach, test } = require("node:test");
const { strFromU8, unzipSync } = require("fflate");
const { PASSWORD, createImage, startApp, usePhotoStore } = require("./helpers");
const { deleteAccount } = require("../services/accountDeletionService");
const { exportAccount } = require("../services/accountExportService");
const { hashPassword } = require("../services/authService");
const { setTransport } = require("../services/mailer");
const { createSession } = require("../services/sessionService");
const { manageHandlers } = require("../scripts/report-handlers");

const SECRET_TEXT = "Dette er min egen forklaring";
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
  latitude: "59.4812",
  longitude: "6.2534",
};

usePhotoStore();
const mail = [];
let app;
let db;
let handler;
let counter = 0;

before(async () => {
  app = await startApp();
  db = app.db;
});

// Every test starts with an empty queue and one handler.
beforeEach(async () => {
  setTransport(async (message) => mail.push(message));
  mail.length = 0;
  await db.reports.destroy({ where: {} });
  await db.users.update({ handlesReports: false }, { where: {} });
  handler = await createUser({ handlesReports: true });
});

after(() => app?.stop());

async function createUser(values = {}) {
  const name = `reporter${++counter}`;
  const user = await db.users.create({
    fullName: `Konto ${name}`,
    email: `${name}@example.com`,
    emailVerifiedAt: new Date(),
    ...values,
  });
  return {
    id: user.id,
    name: user.fullName,
    email: user.email,
    cookie: `token=${await createSession(user.id)}`,
  };
}

async function createSpace(type) {
  const slug = `rapport-${++counter}`;
  const isVald = type === "vald";
  const vald =
    isVald && (await db.vald.create({ name: slug, river: "x", site: slug }));
  const space = await db.spaces.create({
    type,
    name: slug,
    slug,
    joinPolicy: "invite",
    needsApproval: isVald,
    publicCatches: isVald,
    valdId: vald ? vald.id : null,
  });
  const people = {};
  for (const [name, role] of [
    ["fisher", "member"],
    ["member", "member"],
    ["moderator", "moderator"],
    ["owner", "owner"],
  ]) {
    people[name] = await createUser();
    const { id } = await db.memberships.create({
      spaceId: space.id,
      userId: people[name].id,
      role,
    });
    people[name].memberId = id;
  }
  return { space, slug, ...people };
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
  const url = path.startsWith("/s/") ? path : `/api/v1${path}`;
  const response = await fetch(`${app.base}${url}`, {
    method,
    headers,
    body: data,
  });
  const text = await response.text();
  return {
    status: response.status,
    text,
    body: /^[[{]/.test(text) ? JSON.parse(text) : null,
  };
}

async function expect(status, method, path, options) {
  const response = await call(method, path, options);
  assert.equal(response.status, status, `${method} ${path}: ${response.text}`);
  return response.body;
}

// Registers a catch with a photo, approved in a vald.
async function submit({ slug, space, fisher, moderator }, values = {}) {
  const item = await expect(201, "POST", `/spaces/${slug}/catches`, {
    as: fisher,
    form: {
      ...CATCH,
      submissionId: crypto.randomBytes(16).toString("hex"),
      ...values,
    },
    image: await createImage(),
  });
  if (space.needsApproval) {
    await expect(204, "POST", `/catches/${item.id}/review`, {
      as: moderator,
      body: { status: "approved", revision: item.revision },
    });
  }
  return item;
}

const report = (as, item, values = {}, status = 201) =>
  expect(status, "POST", `/catches/${item.id}/report`, {
    as,
    body: {
      about: "catch",
      category: "privacy",
      explanation: SECRET_TEXT,
      ...values,
    },
  });

const getQueue = (as = handler) => expect(200, "GET", "/cases", { as });

function decide(item, decision, values = {}, { as = handler, status = 204 } = {}) {
  return expect(status, "POST", "/cases/decide", {
    as,
    body: {
      reportIds: item.reports.map(({ id }) => id),
      revision: item.catch?.revision,
      decision,
      note: "Bryter reglene",
      ...values,
    },
  });
}

const undo = (item, what) =>
  expect(204, "POST", "/cases/undo", {
    as: handler,
    body: { reportIds: item.reports.map(({ id }) => id), what },
  });

async function listIds(slug, as) {
  const { catches } = await expect(200, "GET", `/spaces/${slug}/catches`, { as });
  return catches.map(({ id }) => id);
}

async function waitFor(check) {
  for (let i = 0; i < 100 && !check(); i++) {
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.ok(check());
}

for (const type of ["group", "vald"]) {
  test(`${type}: a hidden catch is gone for everyone but its owner`, async () => {
    const space = await createSpace(type);
    const { slug, fisher, member, moderator, owner } = space;
    const item = await submit(space);
    const other = await submit(space);
    await report(member, item);

    const [found] = (await getQueue()).open;
    assert.equal(found.kind, "catch");
    assert.equal(found.isUrgent, true);
    assert.equal(found.reports[0].explanation, SECRET_TEXT);
    // Reporting alone hides nothing.
    assert.equal((await listIds(slug, member)).length, 2);

    await decide(found, "hidden", { note: " " }, { status: 400 });
    await decide(found, "hidden");

    for (const as of [member, moderator, owner, handler]) {
      await expect(404, "GET", `/catches/${item.id}`, { as });
      await expect(404, "GET", `/catches/${item.id}/photo`, { as });
      await expect(404, "POST", `/catches/${item.id}/remove`, { as });
    }
    for (const as of [member, moderator, owner]) {
      assert.deepEqual(await listIds(slug, as), [other.id]);
      const seasons = await expect(200, "GET", `/spaces/${slug}/seasons`, { as });
      assert.equal(seasons[0].count, 1);
    }

    const own = await expect(200, "GET", `/catches/${item.id}`, { as: fisher });
    assert.equal(own.moderation, "hidden");
    assert.equal(own.moderationNote, "Bryter reglene");
    await expect(200, "GET", `/catches/${item.id}/photo`, { as: fisher });

    // Changing it does not bring it back, and nobody is asked to approve it.
    await expect(200, "PATCH", `/catches/${item.id}`, {
      as: fisher,
      form: { ...CATCH, weight: "7", revision: own.revision },
      image: await createImage(),
    });
    await expect(404, "GET", `/catches/${item.id}`, { as: moderator });
    assert.deepEqual(await listIds(slug, member), [other.id]);
    if (type === "vald") {
      assert.deepEqual(
        await expect(200, "GET", `/spaces/${slug}/waiting`, { as: moderator }),
        [],
      );
      const details = await expect(200, "GET", `/spaces/${slug}`, {
        as: moderator,
      });
      assert.equal(details.waitingCount, 0);
    }

    const { open, closed } = await getQueue();
    assert.deepEqual(open, []);
    assert.equal(closed[0].decision, "hidden");
    await undo(closed[0], "catch");
    await expect(200, "GET", `/catches/${item.id}`, { as: moderator });
    const [log] = await db.auditLog.findAll({
      where: { action: "report.decided", actorId: handler.id },
    });
    assert.equal(log.details.decision, "hidden");
  });
}

test("a hidden photo is gone, and the rest of the catch stays", async () => {
  const space = await createSpace("group");
  const { slug, fisher, member, moderator } = space;
  const item = await submit(space);
  const other = await submit(space);
  await report(member, item, { about: "photo", category: "image" });
  const [found] = (await getQueue()).open;
  await expect(200, "GET", `/reports/${found.id}/photo`, { as: handler });
  await expect(403, "GET", `/reports/${found.id}/photo`, { as: member });
  await decide(found, "photo_hidden");

  for (const as of [member, moderator]) {
    const seen = await expect(200, "GET", `/catches/${item.id}`, { as });
    assert.equal(seen.photo, null);
    assert.equal(seen.moderation, undefined);
    await expect(404, "GET", `/catches/${item.id}/photo`, { as });
    await expect(200, "GET", `/catches/${other.id}/photo`, { as });
  }
  assert.equal((await listIds(slug, member)).length, 2);
  const own = await expect(200, "GET", `/catches/${item.id}`, { as: fisher });
  assert.ok(own.photo);
  await report(member, item, { about: "photo" }, 400);

  // Editing the text keeps it hidden. Another photo is a new start.
  const edit = (form, image) =>
    expect(200, "PATCH", `/catches/${item.id}`, {
      as: fisher,
      form: { ...CATCH, ...form },
      image,
    });
  const edited = await edit({ revision: own.revision, weight: "8" });
  await expect(404, "GET", `/catches/${item.id}/photo`, { as: member });
  await edit({ revision: edited.revision }, await createImage());
  await expect(200, "GET", `/catches/${item.id}/photo`, { as: member });
});

test("a hidden catch and photo are gone from the old pages too", async () => {
  const space = await createSpace("vald");
  const { slug, moderator, member } = space;
  const item = await submit(space);
  const base = `/s/${slug}/pins`;
  assert.equal((await expect(200, "GET", base)).length, 1);

  await report(member, item, { about: "photo" });
  await decide((await getQueue()).open[0], "photo_hidden");
  assert.equal((await expect(200, "GET", base))[0].image, null);

  await report(member, item);
  await decide((await getQueue()).open[0], "hidden");
  assert.deepEqual(await expect(200, "GET", base), []);
  assert.equal((await call("GET", `/s/${slug}/pin/${item.id}`)).status, 404);
  const search = await expect(200, "POST", `${base}/search`, {
    body: { search: "Test" },
  });
  assert.equal(search.totalResults, 0);
  const edit = await call("GET", `/s/${slug}/edit/${item.id}`, {
    as: moderator,
  });
  assert.equal(edit.status, 403);
  // What the version before memberships reads.
  const pin = await db.pins.findByPk(item.id);
  assert.equal(pin.published, false);
  assert.equal(pin.valdId, null);
});

test("nobody learns who reported, and the position is left out", async () => {
  const space = await createSpace("group");
  const { slug, fisher, member, owner } = space;
  const item = await submit(space);
  await report(member, item);

  const queue = await call("GET", "/cases", { as: handler });
  assert.doesNotMatch(queue.text, new RegExp(`${member.name}|${member.email}`));
  assert.doesNotMatch(queue.text, /reporter[A-Z]|"reporterId"|59\.48|6\.25/);
  for (const as of [fisher, owner, member]) {
    await expect(403, "GET", "/cases", { as });
    const page = await call("GET", `/catches/${item.id}`, { as });
    assert.doesNotMatch(page.text, new RegExp(SECRET_TEXT));
    const me = await expect(200, "GET", "/me", { as });
    assert.equal("openCaseCount" in me, false);
  }
  await expect(401, "GET", "/cases");
  await decide((await getQueue()).open[0], "hidden", {}, {
    as: owner,
    status: 403,
  });

  await waitFor(() => mail.length === 1);
  assert.equal(mail[0].to, handler.email);
  assert.doesNotMatch(JSON.stringify(mail[0]), /Konto|rapport-|forklaring/);

  const mine = await expect(200, "GET", "/safety", { as: member });
  assert.equal(mine.reported[0].spaceName, slug);
  assert.equal(mine.reported[0].isResolved, false);
  await decide((await getQueue()).open[0], "dismissed", { note: "" });
  const after = await call("GET", "/safety", { as: member });
  assert.equal(after.body.reported[0].isResolved, true);
  assert.doesNotMatch(after.text, /dismissed/);
  await expect(200, "GET", `/catches/${item.id}`, { as: member });
});

test("a complaint goes past the people it is about", async () => {
  const space = await createSpace("vald");
  const { slug, member, owner, fisher } = space;
  await db.users.update(
    { handlesReports: true },
    { where: { id: [owner.id, fisher.id] } },
  );
  await expect(201, "POST", `/spaces/${slug}/report`, {
    as: member,
    body: { category: "misconduct", explanation: "Sletter fangstene mine" },
  });
  const item = await submit(space);
  await report(member, item);

  const kinds = async (as) => (await getQueue(as)).open.map(({ kind }) => kind);
  assert.deepEqual(await kinds(handler), ["catch", "space"]);
  assert.deepEqual(await kinds(owner), ["catch"]); // Runs the vald
  assert.deepEqual(await kinds(fisher), ["space"]); // Registered the catch
  const found = (await getQueue()).open.find(({ kind }) => kind === "catch");
  await decide(found, "dismissed", {}, { as: fisher, status: 404 });
  await expect(404, "GET", `/reports/${found.id}/photo`, { as: fisher });
  assert.equal(
    (await expect(200, "GET", "/me", { as: owner })).openCaseCount,
    1,
  );
  await waitFor(() => mail.length === 4);
  assert.equal(mail.filter(({ to }) => to === owner.email).length, 1);

  // The script says when nobody can take a complaint.
  const lines = [];
  const log = (line) => lines.push(line);
  await manageHandlers({ remove: handler.email, log });
  assert.doesNotMatch(lines.join(), /cannot be seen/);
  await manageHandlers({ remove: fisher.email, log });
  assert.match(lines.at(-1), /^1 open reports cannot be seen/);
  await expect(403, "GET", "/cases", { as: handler });
  await assert.rejects(manageHandlers({ add: "nobody@example.com", log }));
});

test("reports about the same catch are one case, and later ones stay", async () => {
  const space = await createSpace("group");
  const { fisher, member, moderator, owner } = space;
  const item = await submit(space);
  await Promise.all([report(member, item), report(member, item)]);
  await report(member, item, { category: "spam", explanation: "Mer" });
  await report(moderator, item, { about: "photo" });
  const [found, ...rest] = (await getQueue()).open;
  assert.equal(rest.length, 0);
  assert.equal(found.reports.length, 2);
  assert.equal(found.reports[0].explanation, `${SECRET_TEXT}\n\nMer`);
  assert.equal(found.reports[0].isChanged, false);

  // The owner changes it while the handler is reading.
  const own = await expect(200, "GET", `/catches/${item.id}`, { as: fisher });
  await expect(200, "PATCH", `/catches/${item.id}`, {
    as: fisher,
    form: { ...CATCH, weight: "9", revision: own.revision },
  });
  await decide(found, "dismissed", {}, { status: 409 });
  const [changed] = (await getQueue()).open;
  assert.deepEqual(
    changed.reports.map(({ isChanged }) => isChanged),
    [true, false], // The photo is the same.
  );

  await report(owner, item);
  await decide(changed, "dismissed");
  await decide(changed, "hidden", {}, { status: 409 });
  const { open } = await getQueue();
  assert.equal(open.length, 1);
  assert.equal(open[0].reports.length, 1);

  // A deleted catch leaves the report, without pointing at it.
  await expect(204, "DELETE", `/catches/${item.id}`, { as: fisher });
  const [gone] = (await getQueue()).open;
  assert.equal(gone.kind, "gone");
  await decide(gone, "hidden", {}, { status: 400 });
  await decide(gone, "handled");
});

test("a report must make sense", async () => {
  const space = await createSpace("group");
  const { slug, fisher, member } = space;
  const item = await submit(space);
  const outsider = await createUser();
  await report(outsider, item, {}, 404);
  await report(undefined, item, {}, 401);
  await report(fisher, item, {}, 400);
  await report(member, item, { about: "space" }, 400);
  await report(member, item, { category: "nonsense" }, 400);
  await report(member, item, { category: "other", explanation: " " }, 400);
  await report(member, item, { explanation: "x".repeat(1001) }, 400);
  const members = `/spaces/${slug}/members`;
  const body = { category: "spam" };
  await expect(400, "POST", `${members}/${member.memberId}/report`, {
    as: member,
    body,
  });
  await expect(404, "POST", `${members}/${fisher.memberId}/report`, {
    as: outsider,
    body,
  });
  await expect(404, "POST", `/spaces/${slug}/report`, {
    as: outsider,
    body: { category: "privacy" },
  });
  assert.equal(await db.reports.count(), 0);
});

test("closing an account logs it out, and it can be opened again", async () => {
  const space = await createSpace("group");
  const { slug, fisher, member } = space;
  await db.users.update(
    { password: await hashPassword(PASSWORD) },
    { where: { id: fisher.id } },
  );
  const login = { body: { email: fisher.email, password: PASSWORD } };
  await expect(
    201,
    "POST",
    `/spaces/${slug}/members/${fisher.memberId}/report`,
    { as: member, body: { category: "harassment" } },
  );
  const [found] = (await getQueue()).open;
  assert.equal(found.kind, "user");
  assert.equal(found.person.name, fisher.name);
  await decide(found, "photo_hidden", {}, { status: 400 });
  await decide(found, "suspended");
  await expect(401, "GET", "/me", { as: fisher });
  await expect(403, "POST", "/auth/login", login);

  await undo((await getQueue()).closed[0], "account");
  await expect(200, "POST", "/auth/login", login);

  // Both at once, from a catch.
  const item = await submit({ ...space, fisher: member });
  await report(space.owner, item);
  await decide((await getQueue()).open[0], "hidden", { closesAccount: true });
  await expect(401, "GET", "/me", { as: member });
});

test("two people who are blocked do not see each other's catches", async () => {
  const space = await createSpace("group");
  const { slug, fisher, member, moderator, owner } = space;
  const theirs = await submit(space);
  const mine = await submit({ ...space, fisher: member });
  const old = await submit(space);
  await db.pins.update({ userId: null }, { where: { id: old.id } });
  await expect(204, "POST", `/catches/${theirs.id}/block`, { as: member });

  assert.deepEqual(await listIds(slug, member), [old.id, mine.id]);
  assert.deepEqual(await listIds(slug, fisher), [old.id, theirs.id]);
  await expect(404, "GET", `/catches/${theirs.id}`, { as: member });
  await expect(404, "GET", `/catches/${theirs.id}/photo`, { as: member });
  await expect(404, "GET", `/catches/${mine.id}`, { as: fisher });
  assert.equal((await listIds(slug, owner)).length, 3);

  // The one who is blocked is not told.
  const other = await expect(200, "GET", "/safety", { as: fisher });
  assert.deepEqual(other.blocked, []);

  // A block does not hide anything from those who run the group.
  await expect(
    204,
    "POST",
    `/spaces/${slug}/members/${moderator.memberId}/block`,
    { as: member },
  );
  assert.equal((await listIds(slug, moderator)).length, 3);
  await expect(200, "GET", `/catches/${mine.id}`, { as: moderator });

  const { blocked } = await expect(200, "GET", "/safety", { as: member });
  assert.deepEqual(
    blocked.map(({ label }) => label),
    [moderator.name, "Test Fisker"], // The name on the catch, not the account
  );
  const id = blocked[1].id;
  await expect(204, "DELETE", `/blocks/${id}`, { as: fisher });
  assert.equal((await listIds(slug, member)).length, 2);
  await expect(204, "DELETE", `/blocks/${id}`, { as: member });
  assert.equal((await listIds(slug, member)).length, 3);

  await expect(400, "POST", `/catches/${old.id}/block`, { as: member });
  await expect(400, "POST", `/catches/${mine.id}/block`, { as: member });
});

async function readExport({ id }) {
  const chunks = [];
  for await (const chunk of await exportAccount(await db.users.findByPk(id))) {
    chunks.push(chunk);
  }
  return strFromU8(unzipSync(Buffer.concat(chunks))["konto.json"]);
}

test("a download has own reports and blocks, and tells nothing about others'", async () => {
  const space = await createSpace("group");
  const { fisher, member } = space;
  const item = await submit(space);
  await report(member, item);
  await expect(204, "POST", `/catches/${item.id}/block`, { as: member });

  const mine = JSON.parse(await readExport(member));
  assert.equal(mine.rapporterDuHarSendt[0].forklaring, SECRET_TEXT);
  assert.equal(mine.duHarBlokkert[0].navn, "Test Fisker");

  await decide((await getQueue()).open[0], "dismissed");
  const theirs = await readExport(fisher);
  assert.doesNotMatch(theirs, /report\.|dismissed|Dette er min/);
  assert.deepEqual(JSON.parse(theirs).duHarBlokkert, []);

  await report(space.owner, item);
  await decide((await getQueue()).open[0], "hidden");
  const [own] = JSON.parse(await readExport(fisher)).fangster;
  assert.equal(own.skjultEtterRapport, "fangsten");
  assert.equal(own.hvorforDenErSkjult, "Bryter reglene");
});

test("a hidden catch that a vald keeps stays hidden without its owner", async () => {
  const space = await createSpace("vald");
  const { slug, fisher, member, moderator } = space;
  const item = await submit(space);
  await report(member, item);
  await decide((await getQueue()).open[0], "hidden");
  await deleteAccount(await db.users.findByPk(fisher.id));
  const pin = await db.pins.findByPk(item.id);
  assert.equal(pin.moderation, "hidden");
  assert.equal(pin.moderationNote, null);
  await expect(404, "GET", `/catches/${item.id}`, { as: moderator });
  assert.deepEqual(await listIds(slug, member), []);
});

test("deleting accounts leaves the report without names", async () => {
  const space = await createSpace("group");
  const { fisher, member } = space;
  const item = await submit(space);
  await report(member, item);
  await expect(204, "POST", `/catches/${item.id}/block`, { as: member });
  await db.users.destroy({ where: { id: [fisher.id, member.id] } });
  const [found] = (await getQueue()).open;
  assert.equal(found.person, null);
  assert.equal(await db.userBlocks.count({ where: { blockerId: member.id } }), 0);
  await decide(found, "dismissed");
});
