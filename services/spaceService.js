// Groups and valds, who is in them, and invitations. Every change to who has
// access goes through here.
const crypto = require("crypto");
const { Op } = require("sequelize");
const db = require("../db");
const { getAppUrl } = require("./appUrl");
const {
  can,
  canGiveRole,
  canGuestsReport,
  getAllowedActions,
  getRank,
} = require("./accessRules");
const { endSharesOf } = require("./catchShares");
const { AppError } = require("./errors");
const { listSpecies } = require("./speciesService");
const { createToken, hashToken } = require("./tokens");

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_INVITATION_USES = 50;
const MAX_INVITATION_DAYS = 30;

// The same answer for a hidden group and for an address that does not exist.
const notFound = () =>
  new AppError(404, "not_found", "Fant ikke gruppa eller valdet.");
const forbidden = () =>
  new AppError(403, "forbidden", "Du har ikke tilgang til dette.");
const invitationInvalid = () =>
  new AppError(404, "invitation_invalid", "Invitasjonen virker ikke lenger.");

function getActiveRole(membership) {
  return membership?.status === "active" ? membership.role : null;
}

async function record(transaction, action, { space, actor, target, details }) {
  await db.auditLog.create(
    {
      action,
      details,
      spaceId: space.id,
      actorId: actor?.id,
      targetUserId: target,
    },
    { transaction },
  );
}

// users.valdId and users.role are what the previous version of the app reads.
// Keeping them right means that going back to it does not give anyone access
// they have lost. This version never reads them to decide access.
async function updateLegacyColumns(space, membership, transaction) {
  if (!space.valdId) {
    return;
  }
  const role = getActiveRole(membership);
  const values = role
    ? {
        valdId: space.valdId,
        role: getRank(role) >= getRank("admin") ? "admin" : "user",
      }
    : { valdId: null, role: "user" };
  await db.users.update(values, {
    where: {
      id: membership.userId,
      valdId: role ? { [Op.or]: [null, space.valdId] } : space.valdId,
    },
    transaction,
  });
}

// Someone who registered while the previous version was still running has a
// vald in users, but no membership. Called at login. A person who has left or
// been removed has a membership row, so this never lets them back in.
async function addMissingMembership(user) {
  if (!user.valdId) {
    return;
  }
  const space = await db.spaces.findOne({ where: { valdId: user.valdId } });
  if (space) {
    await db.memberships.findOrCreate({
      where: { spaceId: space.id, userId: user.id },
      defaults: { role: user.role === "admin" ? "admin" : "member" },
    });
  }
}

async function getRoleInVald(userId, valdId) {
  const membership = await db.memberships.findOne({
    where: { userId, status: "active" },
    include: { model: db.spaces, where: { valdId, status: "active" } },
  });
  return getActiveRole(membership);
}

function describeSpace(space, membership) {
  const role = getActiveRole(membership);
  return {
    slug: space.slug,
    name: space.name,
    type: space.type,
    joinPolicy: space.joinPolicy,
    role,
    isWaiting: membership?.status === "waiting",
    needsApproval: space.needsApproval,
    publicCatches: space.type === "vald" && space.publicCatches,
    guestReports: canGuestsReport(space),
    area: role || space.type === "vald" ? (space.area ?? null) : null,
    allowed: getAllowedActions(space.type, role),
  };
}

async function listSpaces(user) {
  const memberships = await db.memberships.findAll({
    where: { userId: user.id, status: ["active", "waiting"] },
    include: { model: db.spaces, where: { status: "active" } },
    order: [[db.spaces, "name", "ASC"]],
  });
  return memberships.map((membership) =>
    describeSpace(membership.space, membership),
  );
}

// Finds a space the viewer may know about. A vald is known to everyone.
async function findSpace(user, slug, options = {}) {
  const space = await db.spaces.findOne({
    where: { slug: String(slug), status: "active" },
    ...options,
  });
  if (!space) {
    throw notFound();
  }
  const membership =
    user &&
    (await db.memberships.findOne({
      where: { spaceId: space.id, userId: user.id },
      ...options,
    }));
  // Someone waiting to join already knows the name from the invitation.
  const isKnown = ["active", "waiting"].includes(membership?.status);
  if (space.type === "group" && !isKnown) {
    throw notFound();
  }
  return { space, membership, role: getActiveRole(membership) };
}

async function requireAccess(user, slug, action, options) {
  const found = await findSpace(user, slug, options);
  if (!can(found.space.type, found.role, action)) {
    throw forbidden();
  }
  return found;
}

// Runs a change to a space's members with the space locked, so two changes at
// the same time cannot remove the last owner or use an invitation twice.
function changeSpace(callback) {
  return db.sequelize.transaction((transaction) =>
    callback({ transaction, lock: transaction.LOCK.UPDATE }),
  );
}

async function getSpace(user, slug) {
  const { space, membership, role } = await findSpace(user, slug);
  const where = { spaceId: space.id };
  return {
    ...describeSpace(space, membership),
    rules: role || space.type === "vald" ? space.rules : null,
    species: await listSpecies(space),
    ...(can(space.type, role, "members.view") && {
      memberCount: await db.memberships.count({
        where: { ...where, status: "active" },
      }),
    }),
    ...(can(space.type, role, "catches.approve") && {
      waitingCount: await db.catchShares.count({
        where: { ...where, status: "waiting" },
        include: {
          model: db.pins,
          where: { moderation: { [Op.ne]: "hidden" } },
        },
      }),
    }),
  };
}

function getSlug(name) {
  const base = name
    .toLowerCase()
    .replace(/æ/g, "ae")
    .replace(/ø/g, "o")
    .replace(/å/g, "a")
    .normalize("NFD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  // The random part keeps the address from showing which group names are taken.
  return `${base || "gruppe"}-${crypto.randomBytes(4).toString("hex")}`;
}

function requireVerified(user) {
  if (!user.emailVerifiedAt) {
    throw new AppError(
      403,
      "email_not_verified",
      "Du må bekrefte e-postadressen din først.",
    );
  }
}

async function createGroup(user, name) {
  const trimmed = typeof name === "string" ? name.trim() : "";
  if (trimmed.length < 2 || trimmed.length > 60) {
    throw new AppError(
      400,
      "invalid_name",
      "Navnet må ha mellom 2 og 60 tegn.",
    );
  }
  requireVerified(user);
  return db.sequelize.transaction(async (transaction) => {
    const space = await db.spaces.create(
      {
        type: "group",
        name: trimmed,
        slug: getSlug(trimmed),
        joinPolicy: "invite",
      },
      { transaction },
    );
    const membership = await db.memberships.create(
      { spaceId: space.id, userId: user.id, role: "owner" },
      { transaction },
    );
    await record(transaction, "group.created", { space, actor: user });
    return describeSpace(space, membership);
  });
}

// Used by scripts and test data, not by the website.
async function createVald({ name, river, slug, area = null }) {
  return db.sequelize.transaction(async (transaction) => {
    const vald = await db.vald.create(
      { name, river, site: slug },
      { transaction },
    );
    return db.spaces.create(
      {
        type: "vald",
        name,
        slug,
        joinPolicy: "open",
        needsApproval: true,
        publicCatches: true,
        area,
        valdId: vald.id,
      },
      { transaction },
    );
  });
}

// Adds the user, inside a transaction that has locked the space. Someone who
// was removed must be accepted by an admin, also with a valid invitation.
async function addMember(user, space, { hasInvitation = false, ...options }) {
  const { transaction } = options;
  const where = { spaceId: space.id, userId: user.id };
  const existing = await db.memberships.findOne({ where, ...options });
  if (["active", "waiting"].includes(existing?.status)) {
    return { membership: existing, isNew: false };
  }
  if (space.joinPolicy === "invite" && !hasInvitation) {
    throw forbidden();
  }
  // Anyone can register at an open vald, so asking for a verified address there
  // would only stop people who already have an account.
  if (space.joinPolicy !== "open") {
    const others = await db.memberships.count({
      where: { userId: user.id, status: ["active", "waiting"] },
      transaction,
    });
    if (others > 0) {
      requireVerified(user);
    }
  }

  const isAccepted =
    existing?.status !== "removed" &&
    (hasInvitation || space.joinPolicy === "open");
  const values = { role: "member", status: isAccepted ? "active" : "waiting" };
  const membership = existing
    ? await existing.update(values, { transaction })
    : await db.memberships.create({ ...where, ...values }, { transaction });
  await updateLegacyColumns(space, membership, transaction);
  await record(transaction, "member.joined", {
    space,
    actor: user,
    target: user.id,
    details: { status: membership.status, hasInvitation },
  });
  return { membership, isNew: true };
}

// The address on the sign at a vald. Signs stay up for years, so /v/ must keep
// working even if the pages behind it move. See app.js.
async function getSignAddress(user, slug) {
  const { space } = await requireAccess(user, slug, "members.manage");
  if (space.type !== "vald" || space.joinPolicy === "invite") {
    throw notFound();
  }
  const path = `/v/${encodeURIComponent(space.slug)}`;
  return { url: new URL(path, getAppUrl()).href };
}

function joinSpace(user, slug) {
  return changeSpace(async (options) => {
    const { space } = await findSpace(user, slug, options);
    const { membership } = await addMember(user, space, options);
    return describeSpace(space, membership);
  });
}

async function requireOtherOwner(space, membership, transaction) {
  if (getActiveRole(membership) !== "owner") {
    return;
  }
  const owners = await db.memberships.count({
    where: {
      spaceId: space.id,
      role: "owner",
      status: "active",
      id: { [Op.ne]: membership.id },
    },
    transaction,
  });
  if (owners === 0) {
    throw new AppError(
      409,
      "last_owner",
      "Gjør noen andre til eier først. Det må alltid være en eier.",
    );
  }
}

// The role goes back to member, so coming back does not restore it.
async function endMembership(space, membership, status, transaction) {
  await requireOtherOwner(space, membership, transaction);
  await membership.update({ status, role: "member" }, { transaction });
  await updateLegacyColumns(space, membership, transaction);
  await endSharesOf(membership.userId, space, transaction);
}

function leaveSpace(user, slug) {
  return changeSpace(async (options) => {
    const { space, membership } = await findSpace(user, slug, options);
    if (!["active", "waiting"].includes(membership?.status)) {
      throw notFound();
    }
    // Someone who withdraws while waiting may have been removed earlier, and
    // must still be accepted by an admin next time.
    const status = membership.status === "waiting" ? "removed" : "left";
    await endMembership(space, membership, status, options.transaction);
    await record(options.transaction, "member.left", {
      space,
      actor: user,
      target: user.id,
    });
  });
}

async function listMembers(user, slug) {
  const { space, role } = await requireAccess(user, slug, "members.view");
  const canManage = can(space.type, role, "members.manage");
  const showEmail = can(space.type, role, "members.viewEmail");
  const members = await db.memberships.findAll({
    where: {
      spaceId: space.id,
      status: canManage ? ["active", "waiting"] : "active",
    },
    include: { model: db.users, attributes: ["id", "fullName", "email"] },
  });
  return members
    .sort(
      (a, b) =>
        getRank(b.role) - getRank(a.role) ||
        (a.user.fullName ?? "").localeCompare(b.user.fullName ?? "", "nb"),
    )
    .map((member) => {
      const isMe = member.userId === user.id;
      const isLower = getRank(member.role) < getRank(role);
      return {
        id: member.id,
        name: member.user.fullName,
        role: member.role,
        status: member.status,
        joinedAt: member.createdAt,
        isMe,
        canManage: canManage && !isMe && isLower,
        ...(showEmail && { email: member.user.email }),
      };
    });
}

// Finds a member the actor may change: never someone with the same or a
// higher role.
async function findManagedMember(user, slug, memberId, options) {
  const found = await requireAccess(user, slug, "members.manage", options);
  const target = await db.memberships.findOne({
    where: {
      id: Number(memberId) || 0,
      spaceId: found.space.id,
      status: ["active", "waiting"],
    },
    include: { model: db.users, attributes: ["id", "emailVerifiedAt"] },
    ...options,
  });
  if (!target) {
    throw new AppError(404, "member_not_found", "Fant ikke medlemmet.");
  }
  if (getRank(target.role) >= getRank(found.role)) {
    throw forbidden();
  }
  return { ...found, target };
}

function acceptMember(user, slug, memberId) {
  return changeSpace(async (options) => {
    const { space, target } = await findManagedMember(
      user,
      slug,
      memberId,
      options,
    );
    if (target.status === "active") {
      return;
    }
    await target.update({ status: "active" }, options);
    await updateLegacyColumns(space, target, options.transaction);
    await record(options.transaction, "member.accepted", {
      space,
      actor: user,
      target: target.userId,
    });
  });
}

function changeRole(user, slug, memberId, newRole) {
  return changeSpace(async (options) => {
    const { space, role, target } = await findManagedMember(
      user,
      slug,
      memberId,
      options,
    );
    if (target.status !== "active" || !canGiveRole(space.type, role, newRole)) {
      throw forbidden();
    }
    if (newRole !== "member" && !target.user.emailVerifiedAt) {
      throw new AppError(
        409,
        "member_not_verified",
        "Personen må bekrefte e-postadressen sin før rollen kan endres.",
      );
    }
    const from = target.role;
    await target.update({ role: newRole }, options);
    await updateLegacyColumns(space, target, options.transaction);
    await record(options.transaction, "member.role", {
      space,
      actor: user,
      target: target.userId,
      details: { from, to: newRole },
    });
  });
}

function removeMember(user, slug, memberId) {
  return changeSpace(async (options) => {
    const { space, target } = await findManagedMember(
      user,
      slug,
      memberId,
      options,
    );
    await endMembership(space, target, "removed", options.transaction);
    await record(options.transaction, "member.removed", {
      space,
      actor: user,
      target: target.userId,
    });
  });
}

function describeInvitation(invitation) {
  return {
    id: invitation.id,
    maxUses: invitation.maxUses,
    useCount: invitation.useCount,
    expiresAt: invitation.expiresAt,
  };
}

function getUsable() {
  return {
    revokedAt: null,
    expiresAt: { [Op.gt]: new Date() },
    useCount: { [Op.lt]: db.sequelize.col("maxUses") },
  };
}

async function listInvitations(user, slug) {
  const { space } = await requireAccess(user, slug, "invitations.manage");
  const invitations = await db.invitations.findAll({
    where: { spaceId: space.id, ...getUsable() },
    order: [["createdAt", "DESC"]],
  });
  return invitations.map(describeInvitation);
}

async function createInvitation(user, slug, { maxUses, days }) {
  const isWithin = (value, max) =>
    Number.isInteger(value) && value >= 1 && value <= max;
  const { space } = await requireAccess(user, slug, "invitations.manage");
  if (
    !isWithin(maxUses, MAX_INVITATION_USES) ||
    !isWithin(days, MAX_INVITATION_DAYS)
  ) {
    throw new AppError(
      400,
      "invalid_invitation",
      `Velg 1 til ${MAX_INVITATION_USES} personer og 1 til ${MAX_INVITATION_DAYS} dager.`,
    );
  }
  const { token, tokenHash } = createToken();
  const invitation = await db.invitations.create({
    spaceId: space.id,
    createdById: user.id,
    tokenHash,
    maxUses,
    expiresAt: new Date(Date.now() + days * DAY_MS),
  });
  await record(undefined, "invitation.created", {
    space,
    actor: user,
    details: { maxUses, days },
  });
  // The only time the token itself is available.
  return { ...describeInvitation(invitation), token };
}

async function revokeInvitation(user, slug, id) {
  const { space } = await requireAccess(user, slug, "invitations.manage");
  const [changed] = await db.invitations.update(
    { revokedAt: new Date() },
    { where: { id: Number(id) || 0, spaceId: space.id, revokedAt: null } },
  );
  if (changed === 0) {
    throw invitationInvalid();
  }
  await record(undefined, "invitation.revoked", { space, actor: user });
}

function findInvitation(token, options = {}) {
  return db.invitations.findOne({
    where: { tokenHash: hashToken(token), ...getUsable() },
    ...options,
  });
}

async function getInvitation(token) {
  const invitation = await findInvitation(token, {
    include: [
      { model: db.spaces, where: { status: "active" } },
      { model: db.users, as: "createdBy", attributes: ["fullName"] },
    ],
  });
  if (!invitation) {
    throw invitationInvalid();
  }
  return {
    spaceName: invitation.space.name,
    spaceType: invitation.space.type,
    invitedBy: invitation.createdBy?.fullName ?? null,
    memberCount: await db.memberships.count({
      where: { spaceId: invitation.spaceId, status: "active" },
    }),
    expiresAt: invitation.expiresAt,
  };
}

async function acceptInvitation(user, token) {
  const { spaceId } = (await findInvitation(token)) ?? {};
  return changeSpace(async (options) => {
    const space = await db.spaces.findOne({
      where: { id: spaceId ?? 0, status: "active" },
      ...options,
    });
    // Read again now that the space is locked: the last use may be gone.
    const invitation = space && (await findInvitation(token, options));
    if (!invitation) {
      throw invitationInvalid();
    }
    const { membership, isNew } = await addMember(user, space, {
      ...options,
      hasInvitation: true,
    });
    if (isNew) {
      await invitation.increment("useCount", {
        transaction: options.transaction,
      });
    }
    return describeSpace(space, membership);
  });
}

module.exports = {
  acceptInvitation,
  acceptMember,
  addMember,
  addMissingMembership,
  changeRole,
  changeSpace,
  createGroup,
  createInvitation,
  createVald,
  findSpace,
  getInvitation,
  getRoleInVald,
  getSignAddress,
  getSpace,
  joinSpace,
  leaveSpace,
  listInvitations,
  listMembers,
  listSpaces,
  record,
  removeMember,
  requireAccess,
  revokeInvitation,
  updateLegacyColumns,
};
