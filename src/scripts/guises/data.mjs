/* Guise definitions and presented-name resolution (DESIGN-GUISES §3, §4).
 */

import { MODULE_ID } from "../core/const.mjs";
import { getObscuredName } from "../names/obscure.mjs";

const TRUE_FORM = "true";
const DEFAULT_ENTRY = "default";
const CUSTOM_ENTRY = "custom";

// Per-placement token flags; scrubbed from prototypes (§9.1).
const PLACEMENT_FLAGS = ["guise", "lastHidden", "nameDraws", "presentedDisplay", "defaultName", "customName"];

/** The actor guises are defined on: the base actor for unlinked tokens (§3.3). */
function guiseActorFor(tokenDoc) {
  return tokenDoc?.baseActor ?? tokenDoc?.actor ?? null;
}

function normalizeGuise(g = {}) {
  const disp = g.disposition;
  return {
    id: String(g.id || foundry.utils.randomID()),
    label: String(g.label ?? ""),
    name: {
      mode: g.name?.mode === "real" ? "real" : "custom",
      text: String(g.name?.text ?? ""),
      rolled: g.name?.rolled !== false,
    },
    disposition: (disp === null || disp === undefined || disp === "") ? null : Number(disp),
    visage: g.visage?.id ? { id: String(g.visage.id), label: String(g.visage.label ?? "") } : null,
    revealsTo: g.revealsTo ? String(g.revealsTo) : TRUE_FORM,
  };
}

/** `{ list, start }` for an actor, normalized. */
function getGuiseConfig(actor) {
  const raw = actor?.flags?.[MODULE_ID]?.guises ?? {};
  const list = Array.isArray(raw.list) ? raw.list.map(normalizeGuise) : [];
  let start = raw.start ? String(raw.start) : DEFAULT_ENTRY;
  if (![DEFAULT_ENTRY, TRUE_FORM].includes(start) && !list.some(g => g.id === start)) start = DEFAULT_ENTRY;
  return { list, start };
}

async function saveGuiseConfig(actor, config) {
  const list = (config.list ?? []).map(normalizeGuise);
  const ids = new Set(list.map(g => g.id));
  for (const g of list) if (g.revealsTo !== TRUE_FORM && !ids.has(g.revealsTo)) g.revealsTo = TRUE_FORM;
  let start = config.start ?? DEFAULT_ENTRY;
  if (![DEFAULT_ENTRY, TRUE_FORM].includes(start) && !ids.has(start)) start = DEFAULT_ENTRY;
  await actor.update({ [`flags.${MODULE_ID}.guises`]: { list, start } });
}

function joinParts(parts) {
  return parts.join(" ").replace(/\s+/g, " ").trim();
}

/** §4.2: the Actor Name draw shows `noun`; every other draw follows its obscured-name visibility. */
function nameFromDraws(draws, noun) {
  const parts = [];
  for (const d of draws ?? []) {
    if (d?.type === "actor") {
      if (noun) parts.push(noun);
      continue;
    }
    const mode = d?.obscure ?? "both";
    if (mode === "dm") {
      if (d.obscuredText) parts.push(d.obscuredText);
    } else if (d?.value) {
      parts.push(d.value);
    }
  }
  return joinParts(parts);
}

/** The presented name for a guise given a set of draws, or null for "real name". */
function guiseNameWith(guise, draws) {
  if (guise.name.mode === "real") return null;
  const text = guise.name.text.trim();
  const canRebuild = guise.name.rolled && Array.isArray(draws) && draws.some(d => d?.type === "actor");
  const name = canRebuild ? nameFromDraws(draws, text) : text;
  return name || null;
}

/** The token's Default entry name (§3.2), or "" when it has none. */
function defaultNameFor(tokenDoc) {
  const stored = tokenDoc?.getFlag?.(MODULE_ID, "defaultName");
  if (stored) return stored;
  // Tokens from before guises: the obscured name is the default until a guise replaces it.
  if (tokenDoc?.getFlag?.(MODULE_ID, "guise") !== undefined) return "";
  const legacy = getObscuredName(tokenDoc);
  return legacy && legacy !== tokenDoc.name ? legacy : "";
}

/** Active entry id; derived for tokens never touched by a guise. */
function activeEntryId(tokenDoc) {
  const flag = tokenDoc?.getFlag?.(MODULE_ID, "guise");
  if (flag) return String(flag);
  const hidden = !!tokenDoc?.getFlag?.(MODULE_ID, "obscure");
  const name = getObscuredName(tokenDoc);
  return hidden && name && name !== tokenDoc.name ? DEFAULT_ENTRY : TRUE_FORM;
}

/**
 * Every entry the token can switch to, in menu order:
 * `{ id, label, presented, hides, guise?, builtin }`.
 */
function entriesFor(tokenDoc) {
  const out = [];
  out.push({ id: TRUE_FORM, label: game.i18n.localize("TR.Guise.TrueForm"), presented: null, hides: false, builtin: true });

  const def = defaultNameFor(tokenDoc);
  if (def) out.push({ id: DEFAULT_ENTRY, label: game.i18n.localize("TR.Guise.Default"), presented: def, hides: true, builtin: true });

  const draws = tokenDoc?.getFlag?.(MODULE_ID, "nameDraws");
  for (const guise of getGuiseConfig(guiseActorFor(tokenDoc)).list) {
    const presented = guiseNameWith(guise, draws);
    out.push({
      id: guise.id,
      label: guise.label || guise.name.text || game.i18n.localize("TR.Guise.Unnamed"),
      presented,
      hides: !!presented,
      guise,
      builtin: false,
    });
  }

  const custom = tokenDoc?.getFlag?.(MODULE_ID, "customName");
  if (custom) out.push({ id: CUSTOM_ENTRY, label: game.i18n.localize("TR.Guise.Custom"), presented: custom, hides: true, builtin: true });
  return out;
}

function findEntry(tokenDoc, id) {
  return entriesFor(tokenDoc).find(e => e.id === id) ?? null;
}

export {
  CUSTOM_ENTRY,
  DEFAULT_ENTRY,
  PLACEMENT_FLAGS,
  TRUE_FORM,
  activeEntryId,
  defaultNameFor,
  entriesFor,
  findEntry,
  getGuiseConfig,
  guiseActorFor,
  guiseNameWith,
  nameFromDraws,
  normalizeGuise,
  saveGuiseConfig,
};
