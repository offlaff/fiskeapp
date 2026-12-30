// Which species can be registered where. A vald chooses its own. Everywhere
// else it is the common ones.
const db = require("../db");

const describe = ({ id, name }) => ({ id, name });

async function listCommonSpecies() {
  const species = await db.species.findAll({ where: { isCommon: true } });
  return species.map(describe);
}

async function listSpecies(space) {
  const rows = await db.spaceSpecies.findAll({
    where: { spaceId: space.id },
    include: { model: db.species, as: "species", required: true },
    order: [["id", "ASC"]],
  });
  return rows.length > 0
    ? rows.map((row) => describe(row.species))
    : listCommonSpecies();
}

// Called with the space locked. A name nobody has used before is added, but
// only for this space. The database ignores case when it compares names.
async function setSpecies(space, names, transaction) {
  const ids = new Set();
  for (const name of names) {
    const [species] = await db.species.findOrCreate({
      where: { name },
      defaults: { isCommon: false },
      transaction,
    });
    ids.add(species.id);
  }
  await db.spaceSpecies.destroy({ where: { spaceId: space.id }, transaction });
  await db.spaceSpecies.bulkCreate(
    [...ids].map((speciesId) => ({ spaceId: space.id, speciesId })),
    { transaction },
  );
}

module.exports = { listCommonSpecies, listSpecies, setSpecies };
