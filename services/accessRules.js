// Who can do what in a group and in a vald. This is the only place that says
// so: change a row here to change the rule everywhere.
//
// Each cell is the lowest role with access, and null means nobody. Roles build
// on each other, from left to right:
const ROLES = ["member", "moderator", "admin", "owner"];

const ACCESS = {
  "members.view": { group: "member", vald: "admin" },
  "members.viewEmail": { group: null, vald: "admin" },
  // Accept, remove, and change the role of someone with a lower role.
  "members.manage": { group: "admin", vald: "admin" },
  "roles.giveModerator": { group: "admin", vald: "admin" },
  "roles.giveAdmin": { group: "owner", vald: "owner" },
  "roles.giveOwner": { group: "owner", vald: "owner" },
  "invitations.manage": { group: "admin", vald: "admin" },
  "catches.view": { group: "member", vald: "member" },
  "catches.submit": { group: "member", vald: "member" },
  "catches.approve": { group: "moderator", vald: "moderator" },
  "catches.correct": { group: null, vald: "moderator" },
  // Take a catch out of the space. The person who registered it keeps it.
  "catches.remove": { group: "moderator", vald: "moderator" },
  // The person who registered a catch always sees where it was.
  "catches.viewHiddenLocation": { group: null, vald: "moderator" },
  // Say that a day's fishing gave nothing, and see who has said so.
  "emptyDays.submit": { group: null, vald: "member" },
  "emptyDays.manage": { group: null, vald: "moderator" },
  // Download the list as a file.
  "catches.export": { group: null, vald: "admin" },
  // Name, map area, species and fishing rules.
  "settings.manage": { group: null, vald: "admin" },
};

const GIVE_ROLE = {
  member: "members.manage",
  moderator: "roles.giveModerator",
  admin: "roles.giveAdmin",
  owner: "roles.giveOwner",
};

function getRank(role) {
  return ROLES.indexOf(role);
}

// Unknown actions, types and roles are refused.
function can(type, role, action) {
  const lowest = ACCESS[action]?.[type];
  return Boolean(lowest) && getRank(role) >= getRank(lowest);
}

function getAllowedActions(type, role) {
  return Object.keys(ACCESS).filter((action) => can(type, role, action));
}

// Whether someone without an account can send catches. It takes a vald that
// anyone can join, and where somebody looks at each catch before it is shown.
function canGuestsReport(space) {
  return (
    space.type === "vald" &&
    space.status === "active" &&
    space.joinPolicy === "open" &&
    space.needsApproval
  );
}

function canGiveRole(type, role, newRole) {
  return Object.hasOwn(GIVE_ROLE, newRole) && can(type, role, GIVE_ROLE[newRole]);
}

module.exports = {
  ACCESS,
  ROLES,
  can,
  canGuestsReport,
  canGiveRole,
  getAllowedActions,
  getRank,
};
