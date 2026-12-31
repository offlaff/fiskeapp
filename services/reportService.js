// Reports about catches, photos, people, groups and valds. All of them end up
// in one queue, for the people with users.handlesReports. A role in a group or
// a vald gives no access to it, so a complaint about an admin never reaches
// that admin. canHandle covers a handler who is involved.
//
// Who reported is not shown to anyone, and not to handlers either.
const { Op } = require("sequelize");
const db = require("../db");
const { getRank } = require("./accessRules");
const { getAppUrl } = require("./appUrl");
const { blockUser } = require("./blockService");
const { getText } = require("./catchInput");
const {
  DETAILS,
  SHARE,
  SHOWN,
  describePhoto,
  findCatch,
  getPhotoPath,
} = require("./catchService");
const { moderatePin } = require("./catchShares");
const { AppError } = require("./errors");
const { canSendMail, sendMail } = require("./mailer");
const { endAllSessions } = require("./sessionService");
const { changeSpace, findSpace, requireAccess } = require("./spaceService");

const MAX_EXPLANATION = 1000;
const MAX_NOTE = 500;
const MAX_LISTED = 500;
const MAX_CLOSED = 100;

const CONTENT = ["spam", "sexual", "violence", "harassment", "privacy"];
const CATEGORIES = {
  catch: [...CONTENT, "fake", "illegal", "other"],
  photo: [...CONTENT, "image", "copyright", "illegal", "other"],
  user: ["spam", "harassment", "privacy", "fake", "illegal", "other"],
  space: ["misconduct", "harassment", "privacy", "illegal", "other"],
};
// Shown first in the queue.
const URGENT = ["sexual", "violence", "harassment", "privacy", "illegal"];

const DECISIONS = {
  catch: ["dismissed", "handled", "photo_hidden", "hidden"],
  user: ["dismissed", "handled", "suspended"],
  space: ["dismissed", "handled"],
  gone: ["dismissed", "handled"],
};

const invalid = (message) => new AppError(400, "invalid_report", message);
const notFound = () =>
  new AppError(404, "report_not_found", "Fant ikke rapporten.");
const changedMeanwhile = () =>
  new AppError(
    409,
    "report_changed",
    "Saken er endret siden du åpnet den. Last siden på nytt.",
  );

const PERSON = {
  model: db.users,
  as: "reportedUser",
  attributes: ["id", "fullName", "status"],
};
const CASE = [
  PERSON,
  { model: db.spaces, attributes: ["id", "name", "type"] },
  { model: db.pins, include: [...DETAILS, SHARE] },
];

// ---- Reporting

function readReport(about, { category, explanation }) {
  if (!CATEGORIES[about]?.includes(category)) {
    throw invalid("Velg hva det gjelder.");
  }
  const text = getText(explanation);
  if (text.length > MAX_EXPLANATION) {
    throw invalid(`Forklaringen kan ha høyst ${MAX_EXPLANATION} tegn.`);
  }
  if (["other", "misconduct"].includes(category) && !text) {
    throw invalid("Skriv kort hva som er galt.");
  }
  return { category, explanation: text || null };
}

// Someone who reports the same thing again adds to the report that is open.
async function saveReport(user, target, values) {
  const { about, pinId = null, reportedUserId = null, spaceId = null } = target;
  const where = {
    reporterId: user.id,
    about,
    resolvedAt: null,
    ...(about === "user" ? { reportedUserId } : { pinId, spaceId }),
  };
  const { report, isNew } = await db.sequelize.transaction(
    async (transaction) => {
      // Makes a double tap wait for the first one.
      await db.users.findByPk(user.id, {
        transaction,
        lock: transaction.LOCK.UPDATE,
      });
      const open = await db.reports.findOne({ where, transaction });
      if (!open) {
        const report = await db.reports.create(
          { ...target, ...values, reporterId: user.id },
          { transaction },
        );
        return { report, isNew: true };
      }
      const texts = [open.explanation, values.explanation].filter(Boolean);
      await open.update(
        {
          ...target,
          category: values.category,
          explanation:
            [...new Set(texts)].join("\n\n").slice(0, MAX_EXPLANATION) || null,
        },
        { transaction },
      );
      return { report: open, isNew: false };
    },
  );
  if (isNew) {
    notifyHandlers(report).catch((error) =>
      console.error("Report e-mail failed:", error.message),
    );
  }
  return { id: report.id };
}

async function reportCatch(user, id, { about, ...body }) {
  const { pin, access } = await findCatch(user, id);
  if (!["catch", "photo", "user"].includes(about)) {
    throw invalid("Velg hva du vil rapportere.");
  }
  if (!access.canReport) {
    throw invalid("Du kan ikke rapportere din egen fangst.");
  }
  if (about === "photo" && !(access.canViewPhoto && getPhotoPath(pin))) {
    throw invalid("Fangsten har ikke noe bilde.");
  }
  if (about === "user" && !pin.userId) {
    throw invalid("Fangsten er ikke knyttet til noen konto.");
  }
  return saveReport(
    user,
    {
      about,
      pinId: pin.id,
      reportedUserId: pin.userId,
      spaceId: pin.share?.spaceId,
      revision: pin.share?.revision,
      photoId: about === "photo" ? (pin.photo?.id ?? 0) : null,
    },
    readReport(about, body),
  );
}

async function findOtherMember(user, slug, memberId) {
  const { space } = await requireAccess(user, slug, "members.view");
  const member = await db.memberships.findOne({
    where: {
      id: Number(memberId) || 0,
      spaceId: space.id,
      status: ["active", "waiting"],
    },
    include: { model: db.users, attributes: ["id", "fullName"] },
  });
  if (!member) {
    throw new AppError(404, "member_not_found", "Fant ikke medlemmet.");
  }
  if (member.userId === user.id) {
    throw invalid("Du kan ikke rapportere eller blokkere deg selv.");
  }
  return { space, member };
}

async function reportMember(user, slug, memberId, body) {
  const { space, member } = await findOtherMember(user, slug, memberId);
  return saveReport(
    user,
    { about: "user", reportedUserId: member.userId, spaceId: space.id },
    readReport("user", body),
  );
}

// How a group or a vald is run.
async function reportSpace(user, slug, body) {
  const { space } = await findSpace(user, slug);
  return saveReport(
    user,
    { about: "space", spaceId: space.id },
    readReport("space", body),
  );
}

async function blockCatchOwner(user, id) {
  const { pin, access } = await findCatch(user, id);
  if (!access.canBlock) {
    throw new AppError(400, "cannot_block", "Du kan ikke blokkere denne.");
  }
  // Not the name on the account, which the viewer may not know.
  await blockUser(user, pin.userId, pin.name);
}

async function blockMember(user, slug, memberId) {
  const { member } = await findOtherMember(user, slug, memberId);
  await blockUser(user, member.userId, member.user.fullName);
}

// What this person has reported. Says that a report is closed, but not what
// was decided about someone else.
async function listOwnReports(user) {
  const reports = await db.reports.findAll({
    where: { reporterId: user.id },
    include: { model: db.spaces, attributes: ["name"] },
    order: [["id", "DESC"]],
    limit: MAX_CLOSED,
  });
  return reports.map((report) => ({
    id: report.id,
    about: report.about,
    category: report.category,
    spaceName: report.space?.name ?? null,
    createdAt: report.createdAt,
    isResolved: report.resolvedAt !== null,
  }));
}

// ---- The queue

// The groups and valds where this person decides over others' catches.
async function getLedSpaceIds(user, transaction) {
  const memberships = await db.memberships.findAll({
    where: { userId: user.id, status: "active" },
    transaction,
  });
  return memberships
    .filter(({ role }) => getRank(role) >= getRank("moderator"))
    .map(({ spaceId }) => spaceId);
}

// A handler never sees a report about themselves, their own catch, or a group
// or a vald they help to run.
function canHandle(user, report, ledSpaceIds) {
  return (
    report.reportedUserId !== user.id &&
    report.pin?.userId !== user.id &&
    !(report.about === "space" && ledSpaceIds.includes(report.spaceId))
  );
}

function requireHandler(user) {
  if (!user.handlesReports) {
    throw new AppError(403, "forbidden", "Du har ikke tilgang til dette.");
  }
}

function getKind({ about, pin, reportedUser, space }) {
  if (["catch", "photo"].includes(about)) return pin ? "catch" : "gone";
  if (about === "user") return reportedUser ? "user" : "gone";
  return space ? "space" : "gone";
}

// Reports about the same catch, person or place are decided together.
function getCaseKey(report) {
  const kind = getKind(report);
  const id = {
    catch: report.pinId,
    user: report.reportedUserId,
    space: report.spaceId,
    gone: report.id,
  }[kind];
  return `${kind}:${id}`;
}

async function findReports(user, where, options) {
  const [reports, ledSpaceIds] = await Promise.all([
    db.reports.findAll({ where, include: CASE, ...options }),
    getLedSpaceIds(user, options?.transaction),
  ]);
  return reports.filter((report) => canHandle(user, report, ledSpaceIds));
}

function groupReports(reports) {
  const cases = new Map();
  for (const report of reports) {
    const key = getCaseKey(report);
    cases.set(key, [...(cases.get(key) ?? []), report]);
  }
  return [...cases.values()];
}

// The position is left out: a handler does not need it.
function describePin(pin, reportId) {
  const photo = getPhotoPath(pin);
  return {
    name: pin.name?.trim() ?? null,
    speciesName: pin.species?.name ?? null,
    weight: pin.weight,
    length: pin.length,
    date: pin.date,
    baitInfo: pin.baitInfo || null,
    photo: photo?.startsWith("/api/")
      ? `/api/v1/reports/${reportId}/photo?v=${pin.photo?.id ?? 0}`
      : photo,
    moderation: pin.moderation,
    moderationNote: pin.moderationNote,
    revision: pin.share?.revision ?? null,
  };
}

function describeCase(reports) {
  const [first] = reports;
  const { pin, reportedUser, space } = first;
  const kind = getKind(first);
  const last = reports.at(-1);
  return {
    id: first.id,
    kind,
    isUrgent: reports.some(({ category }) => URGENT.includes(category)),
    space: space ? { name: space.name, type: space.type } : null,
    catch: kind === "catch" ? describePin(pin, first.id) : null,
    person: reportedUser
      ? {
          name: reportedUser.fullName,
          isSuspended: reportedUser.status === "suspended",
        }
      : null,
    decisions: DECISIONS[kind],
    reports: reports.map((report) => ({
      id: report.id,
      about: report.about,
      category: report.category,
      explanation: report.explanation,
      createdAt: report.createdAt,
      isChanged:
        kind === "catch" &&
        (report.about === "photo"
          ? report.photoId !== (pin.photo?.id ?? 0)
          : report.revision !== (pin.share?.revision ?? null)),
    })),
    ...(last.resolvedAt && {
      decision: last.decision,
      resolvedAt: last.resolvedAt,
    }),
  };
}

async function listCases(user) {
  requireHandler(user);
  const [open, closed] = await Promise.all([
    findReports(
      user,
      { resolvedAt: null },
      { order: [["id", "ASC"]], limit: MAX_LISTED },
    ),
    findReports(
      user,
      { resolvedAt: { [Op.ne]: null } },
      {
        order: [
          ["resolvedAt", "DESC"],
          ["id", "DESC"],
        ],
        limit: MAX_CLOSED,
      },
    ),
  ]);
  return {
    open: groupReports(open)
      .map(describeCase)
      .sort((a, b) => b.isUrgent - a.isUrgent || a.id - b.id),
    closed: groupReports(closed).map((reports) =>
      describeCase(reports.reverse()),
    ),
  };
}

async function countOpenCases(user) {
  const reports = await findReports(user, { resolvedAt: null });
  return groupReports(reports).length;
}

async function getReportPhoto(user, id, isSmall) {
  requireHandler(user);
  const [report] = await findReports(user, { id: Number(id) || 0 });
  if (!report?.pin) {
    throw notFound();
  }
  return describePhoto(report.pin, isSmall);
}

async function notifyHandlers(report) {
  if (!canSendMail()) {
    return;
  }
  const full = await db.reports.findByPk(report.id, { include: CASE });
  const handlers = await db.users.findAll({
    where: { handlesReports: true, status: "active" },
  });
  for (const handler of handlers) {
    if (canHandle(handler, full, await getLedSpaceIds(handler))) {
      // Nothing about the report itself, because e-mail is easily passed on.
      await sendMail({
        to: handler.email,
        subject: "Ny rapport hos Der tok an",
        text: `Noen har sendt en rapport. Logg inn for å se den:\n\n${new URL("/app/saker", getAppUrl())}`,
      });
    }
  }
}

// ---- Deciding

// Finds a case with everything it can change locked. The space is locked
// first, as everywhere else.
async function changeCase(user, ids, callback) {
  requireHandler(user);
  const where = { id: ids };
  const [found] = await findReports(user, where);
  if (!found) {
    throw notFound();
  }
  return changeSpace(async ({ transaction, lock }) => {
    const options = { transaction, lock };
    const spaceId = found.pin?.share?.spaceId;
    if (spaceId) {
      await db.spaces.findByPk(spaceId, options);
    }
    if (found.pinId) {
      await db.pins.findByPk(found.pinId, options);
    }
    await db.reports.findAll({ where, order: [["id", "ASC"]], ...options });
    const reports = await findReports(user, where, {
      transaction,
      order: [["id", "ASC"]],
    });
    if (
      reports.length !== ids.length ||
      new Set(reports.map(getCaseKey)).size !== 1 ||
      reports[0].pin?.share?.spaceId !== spaceId
    ) {
      throw changedMeanwhile();
    }
    return callback({ reports, first: reports[0], transaction });
  });
}

async function setSuspended(userId, isSuspended, transaction) {
  await db.users.update(
    { status: isSuspended ? "suspended" : "active" },
    { where: { id: userId }, transaction },
  );
  if (isSuspended) {
    await endAllSessions(userId, transaction);
  }
}

function moderate(pin, values, transaction) {
  return moderatePin(pin, pin.share, pin.share?.space, values, transaction);
}

// Without the space, because the log of a space is for those who run it.
function recordAction(action, user, report, details, transaction) {
  return db.auditLog.create(
    {
      action,
      actorId: user.id,
      targetUserId: report.reportedUserId,
      details,
    },
    { transaction },
  );
}

function readIds(ids) {
  const isValid =
    Array.isArray(ids) &&
    ids.length > 0 &&
    ids.length <= MAX_LISTED &&
    ids.every(Number.isInteger);
  if (!isValid) {
    throw invalid("Svaret er ugyldig.");
  }
  return [...new Set(ids)];
}

// reportIds are the ones the handler has read. One that arrived later stays
// open.
async function decide(user, body) {
  const { decision, revision, closesAccount } = body;
  const ids = readIds(body.reportIds);
  const note = getText(body.note);
  const hides = ["photo_hidden", "hidden"].includes(decision);
  if (note.length > MAX_NOTE) {
    throw invalid(`Begrunnelsen kan ha høyst ${MAX_NOTE} tegn.`);
  }
  if (hides && !note) {
    throw invalid("Skriv en begrunnelse til den som registrerte fangsten.");
  }
  await changeCase(user, ids, async ({ reports, first, transaction }) => {
    if (reports.some((report) => report.resolvedAt)) {
      throw changedMeanwhile();
    }
    const { pin, reportedUser } = first;
    const kind = getKind(first);
    if (!DECISIONS[kind].includes(decision)) {
      throw invalid("Svaret er ugyldig.");
    }
    if (kind === "catch" && (pin.share?.revision ?? null) !== revision) {
      throw changedMeanwhile();
    }
    if (decision === "photo_hidden" && !getPhotoPath(pin)) {
      throw changedMeanwhile();
    }
    if (hides) {
      await moderate(
        pin,
        { moderation: decision, moderationNote: note },
        transaction,
      );
    }
    const closes = decision === "suspended" || closesAccount === true;
    if (closes && !reportedUser) {
      throw changedMeanwhile();
    }
    if (closes) {
      await setSuspended(reportedUser.id, true, transaction);
    }
    await db.reports.update(
      { decision, resolvedAt: new Date(), resolvedById: user.id },
      { where: { id: ids }, transaction },
    );
    await recordAction(
      "report.decided",
      user,
      first,
      { reportIds: ids, decision, closesAccount: closes, catchId: pin?.id },
      transaction,
    );
  });
}

// Takes back a decision: shows the catch again, or opens the account.
async function undo(user, { reportIds, what }) {
  const ids = readIds(reportIds);
  if (!["catch", "account"].includes(what)) {
    throw invalid("Svaret er ugyldig.");
  }
  await changeCase(user, ids, async ({ first, transaction }) => {
    const target = what === "catch" ? first.pin : first.reportedUser;
    if (!target) {
      throw changedMeanwhile();
    }
    await (what === "catch"
      ? moderate(target, SHOWN, transaction)
      : setSuspended(target.id, false, transaction));
    await recordAction(
      "report.undone",
      user,
      first,
      { reportIds: ids, what, catchId: first.pin?.id },
      transaction,
    );
  });
}

// For scripts/report-handlers.js: open reports that no handler may see.
async function countUnhandled() {
  const handlers = await db.users.findAll({
    where: { handlesReports: true, status: "active" },
  });
  const seen = new Set();
  for (const handler of handlers) {
    const reports = await findReports(handler, { resolvedAt: null });
    reports.forEach((report) => seen.add(report.id));
  }
  return (await db.reports.count({ where: { resolvedAt: null } })) - seen.size;
}

module.exports = {
  blockCatchOwner,
  blockMember,
  countOpenCases,
  countUnhandled,
  decide,
  getReportPhoto,
  listCases,
  listOwnReports,
  reportCatch,
  reportMember,
  reportSpace,
  undo,
};
