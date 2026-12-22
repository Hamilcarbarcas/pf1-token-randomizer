/* v13 skill ids in our stored data, renamed to PF1 v12's (v14-migration plan § 6).
 *
 * PF1 v12 names skills by camelCase identifiers ("perception", "knowledge.arcana"), not
 * three-letter codes ("per", "kar"). Our settings and the per-actor `skillRandomizer` flag
 * still hold the old codes after PF1's own migration, which knows nothing of them.
 *
 * The world part runs by itself once, at the first GM load (`migration-version`). Packs
 * wait for a call, after PF1 has migrated them:
 *
 *   await game.modules.get("pf1-token-randomizer").api.migrateV14()                                // dry run, world
 *   await game.modules.get("pf1-token-randomizer").api.migrateV14({ dryRun: false, packs: true })  // also every unlocked Actor pack
 *
 * Only values still in old form change, so a second run changes nothing. The Knowledge
 * aliases (`*knowledge`, `*knowledgeClass`) and subskill names are not ids and stay.
 */

import { LOG, MODULE_ID } from "../core/const.mjs";

/** v13 skill id → PF1 v12 full id (skills plan § 1.1). */
const SKILL_IDS = {
  acr: "acrobatics", apr: "appraise", art: "artistry", blf: "bluff", clm: "climb", crf: "craft",
  dip: "diplomacy", dev: "disableDevice", dis: "disguise", esc: "escapeArtist", fly: "fly",
  han: "handleAnimal", hea: "heal", int: "intimidate", kar: "knowledge.arcana",
  kdu: "knowledge.dungeoneering", ken: "knowledge.engineering", kge: "knowledge.geography",
  khi: "knowledge.history", klo: "knowledge.local", kna: "knowledge.nature", kno: "knowledge.nobility",
  kpl: "knowledge.planes", kre: "knowledge.religion", lin: "linguistics", lor: "lore", per: "perception",
  prf: "perform", pro: "profession", rid: "ride", sen: "senseMotive", slt: "sleightOfHand",
  spl: "spellcraft", ste: "stealth", sur: "survival", swm: "swim", umd: "useMagicDevice",
};

/** The version of our stored data this code reads. */
const DATA_VERSION = 1;

const newId = (id) => (typeof id === "string" && Object.hasOwn(SKILL_IDS, id) ? SKILL_IDS[id] : id);

/**
 * A skill config (settings default, actor flag, profile config) with its ids renamed, or
 * null when nothing in it is old. Two old entries that land on one id keep the first.
 */
function migrateSkillConfig(config) {
  if (!config || typeof config !== "object") return null;
  let changed = false;
  const out = foundry.utils.deepClone(config);

  if (Array.isArray(out.entries)) {
    const seen = new Set();
    out.entries = out.entries.filter((entry) => {
      const key = newId(entry?.key);
      if (key !== entry?.key) {
        entry.key = key;
        changed = true;
      }
      if (typeof key !== "string") return true;
      if (seen.has(key)) {
        changed = true;
        return false;
      }
      seen.add(key);
      return true;
    });
  }
  if (Array.isArray(out.excluded)) {
    const renamed = [...new Set(out.excluded.map(newId))];
    if (renamed.length !== out.excluded.length || renamed.some((k, i) => k !== out.excluded[i])) {
      out.excluded = renamed;
      changed = true;
    }
  }
  return changed ? out : null;
}

/** The world settings, renamed. Returns the keys it would change. */
async function migrateSettings(dryRun) {
  const changed = [];
  const write = async (key, value) => {
    changed.push(key);
    if (!dryRun) await game.settings.set(MODULE_ID, key, value);
  };

  const defaults = migrateSkillConfig(game.settings.get(MODULE_ID, "skill-randomizer-defaults"));
  if (defaults) await write("skill-randomizer-defaults", defaults);

  const profiles = game.settings.get(MODULE_ID, "skill-profiles");
  if (Array.isArray(profiles)) {
    let any = false;
    const next = profiles.map((p) => {
      const config = migrateSkillConfig(p?.config);
      if (!config) return p;
      any = true;
      return { ...p, config };
    });
    if (any) await write("skill-profiles", next);
  }

  const groups = game.settings.get(MODULE_ID, "subskill-groups");
  if (Array.isArray(groups) && groups.some((g) => newId(g?.skill) !== g?.skill)) {
    await write("subskill-groups", groups.map((g) => ({ ...g, skill: newId(g?.skill) })));
  }

  const known = game.settings.get(MODULE_ID, "known-subskills");
  if (known && typeof known === "object" && Object.keys(known).some((k) => newId(k) !== k)) {
    const next = {};
    for (const [key, value] of Object.entries(known)) {
      const to = newId(key);
      // A list already under the new key wins; the old one is merged into it.
      const have = Array.isArray(next[to]) ? next[to] : String(next[to] ?? "").split(";");
      const add = Array.isArray(value) ? value : String(value ?? "").split(";");
      next[to] = [...new Set([...have, ...add].map((s) => String(s ?? "").trim()).filter(Boolean))];
    }
    await write("known-subskills", next);
  }
  return changed;
}

/** One actor's flag update, or null. */
function actorUpdate(actor) {
  const config = migrateSkillConfig(actor.getFlag(MODULE_ID, "skillRandomizer"));
  return config ? { [`flags.${MODULE_ID}.skillRandomizer`]: foundry.data.operators.ForcedReplacement.create(config) } : null;
}

/**
 * Rename the old skill ids in our settings and actor flags. GM only.
 * @param {object} [options]
 * @param {boolean} [options.dryRun=true]  Report only.
 * @param {boolean|string[]} [options.packs=false]  Also packs: true for every unlocked Actor
 *   pack, or a list of pack ids. A locked pack is reported and skipped.
 * @returns {Promise<{document: string, change: string}[]>}
 */
async function migrateV14({ dryRun = true, packs = false } = {}) {
  if (!game.user.isGM) {
    ui.notifications.warn(`${MODULE_ID} v14 migration is GM only.`);
    return [];
  }
  const rows = [];
  const failed = [];

  try {
    for (const key of await migrateSettings(dryRun)) rows.push({ document: "World setting", change: key });
  } catch (err) {
    failed.push("settings");
    console.error(`${LOG} v14 migration: settings failed.`, err);
  }

  const run = async (label, actor) => {
    try {
      const update = actorUpdate(actor);
      if (!update) return;
      rows.push({ document: label, change: "skillRandomizer" });
      if (!dryRun) await actor.update(update);
    } catch (err) {
      failed.push(label);
      console.error(`${LOG} v14 migration: "${label}" failed.`, err);
    }
  };

  for (const actor of game.actors) await run(`Actor: ${actor.name}`, actor);

  if (packs) {
    const wanted = Array.isArray(packs) ? new Set(packs) : null;
    for (const pack of game.packs) {
      if (pack.documentName !== "Actor") continue;
      if (wanted && !wanted.has(pack.collection)) continue;
      if (pack.locked) {
        rows.push({ document: `Pack (locked, skipped): ${pack.collection}`, change: "" });
        continue;
      }
      for (const actor of await pack.getDocuments()) await run(`Pack: ${pack.collection} / ${actor.name}`, actor);
    }
  }

  if (rows.length) console.table(rows);
  if (failed.length) ui.notifications.warn(`${MODULE_ID} v14 migration: ${failed.length} failed. See the console.`);
  console.log(`${LOG} v14 skill id migration${dryRun ? " (dry run)" : ""}: ${rows.length} change(s).`);
  return rows;
}

/** The world part, once per world, by the active GM. */
async function runWorldMigration() {
  if (!game.user.isActiveGM) return;
  if (game.settings.get(MODULE_ID, "migration-version") >= DATA_VERSION) return;
  const rows = await migrateV14({ dryRun: false });
  await game.settings.set(MODULE_ID, "migration-version", DATA_VERSION);
  if (rows.length) ui.notifications.info(game.i18n.format("TR.Notif.SkillIdsMigrated", { count: rows.length }));
}

export {
  migrateSkillConfig,
  migrateV14,
  runWorldMigration,
};
