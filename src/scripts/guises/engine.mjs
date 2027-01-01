/* Applying guises (DESIGN-GUISES §5).
 */

import { LOG, MODULE_ID } from "../core/const.mjs";
import { isNameHidden } from "../names/obscure.mjs";
import {
  CUSTOM_ENTRY, DEFAULT_ENTRY, TRUE_FORM, activeEntryId, defaultNameFor, entriesFor, findEntry,
  getGuiseConfig, guiseActorFor,
} from "./data.mjs";

const F = (key) => `flags.${MODULE_ID}.${key}`;

// ─── Visage (§5.1) ──────────────────────────────────────────────────────────────

function visageApi() {
  const mod = game.modules.get("visage");
  return mod?.active ? mod.api ?? null : null;
}

/** Visages available to an actor. `getAvailable` reads only `token.actor`. */
function availableVisages(actor) {
  const api = visageApi();
  if (!api?.getAvailable || !actor) return [];
  try {
    return api.getAvailable({ actor }) ?? [];
  } catch (err) {
    console.warn(`${LOG} Could not list Visages.`, err);
    return [];
  }
}

/** Editor warnings for a Visage: keys into TR.Guise.VisageWarn.*. */
function visageWarnings(visage) {
  const out = [];
  const c = visage?.changes ?? {};
  if (c.disposition !== undefined && c.disposition !== null) out.push("Disposition");
  if (c.name) out.push("Name");
  if (visage?.automation?.enabled && visage.automation.conditions?.length) out.push("Automation");
  return out;
}

/** Whether a guise links a Visage the token can't use (Visage off or Visage deleted). */
function visageMissing(tokenDoc, guise) {
  if (!guise?.visage) return false;
  if (!visageApi()) return true;
  return !availableVisages(guiseActorFor(tokenDoc)).some(v => v.id === guise.visage.id)
    && !availableVisages(tokenDoc.actor).some(v => v.id === guise.visage.id);
}

/** Swap the previous entry's Visage for the next one's. Needs the placed token. */
async function swapVisage(tokenDoc, prevGuise, nextGuise) {
  const prevId = prevGuise?.visage?.id ?? null;
  const nextId = nextGuise?.visage?.id ?? null;
  if (!prevId && !nextId) return;
  const api = visageApi();
  if (!api) return;
  const token = tokenDoc.object ?? canvas?.tokens?.get(tokenDoc.id);
  if (!token || token.document !== tokenDoc) {
    console.warn(`${LOG} Guise Visage skipped: token ${tokenDoc.name} is not on the viewed scene.`);
    return;
  }
  try {
    if (prevId && prevId !== nextId && api.isActive(token, prevId)) await api.remove(token, prevId);
    if (nextId && !api.isActive(token, nextId)) {
      const ok = await api.apply(token, nextId);
      if (!ok) ui.notifications?.warn(game.i18n.format("TR.Guise.Notif.VisageFailed", { label: nextGuise.visage.label || nextId }));
    }
  } catch (err) {
    console.error(`${LOG} Guise Visage swap failed.`, err);
  }
}

// ─── Display mode (§5.3) ────────────────────────────────────────────────────────

function ownerVariant(mode) {
  const M = CONST.TOKEN_DISPLAY_MODES;
  return mode === M.ALWAYS ? M.OWNER : M.OWNER_HOVER;
}

function grantsPlayers(mode) {
  const M = CONST.TOKEN_DISPLAY_MODES;
  return mode === M.HOVER || mode === M.ALWAYS;
}

/** Display-mode changes for hiding the name, merged into `update`. */
function hideDisplay(tokenDoc, update) {
  const M = CONST.TOKEN_DISPLAY_MODES;
  const revealedFrom = tokenDoc.getFlag(MODULE_ID, "revealedFrom");
  if (revealedFrom !== undefined) {
    // Undo an earlier reveal-raise, unless the GM changed the mode since.
    if (tokenDoc.displayName === M.HOVER) update.displayName = revealedFrom;
    update[F("revealedFrom")] = _del;
    if (tokenDoc.displayName === M.HOVER) return;
  }
  const mode = tokenDoc.displayName;
  if (grantsPlayers(mode)) {
    update[F("presentedDisplay")] = mode;
    update.displayName = ownerVariant(mode);
  }
}

/** Display-mode changes for showing the real name, merged into `update`. */
function showDisplay(tokenDoc, update) {
  const M = CONST.TOKEN_DISPLAY_MODES;
  let mode = tokenDoc.displayName;
  const presented = tokenDoc.getFlag(MODULE_ID, "presentedDisplay");
  if (presented !== undefined) {
    if (mode === ownerVariant(presented)) mode = presented;
    update[F("presentedDisplay")] = _del;
  }
  if (!grantsPlayers(mode)) {
    update[F("revealedFrom")] = mode;
    mode = M.HOVER;
  }
  if (mode !== tokenDoc.displayName) update.displayName = mode;
}

// ─── Apply ──────────────────────────────────────────────────────────────────────

/**
 * Switch a token to an entry (§5). `options.customName` sets and applies a one-off
 * name; `options.visage: false` defers the Visage step (placement, §5.5).
 * @returns {Promise<boolean>} false when the entry doesn't exist on this token.
 */
async function applyGuise(tokenDoc, entryId, options = {}) {
  if (!tokenDoc || !game.user?.isGM) return false;
  const custom = typeof options.customName === "string" ? options.customName.trim() : null;
  if (entryId === CUSTOM_ENTRY && custom === "") return false;

  const prevEntry = findEntry(tokenDoc, activeEntryId(tokenDoc));
  let entry;
  if (entryId === CUSTOM_ENTRY && custom) {
    entry = { id: CUSTOM_ENTRY, presented: custom, hides: true };
  } else {
    entry = findEntry(tokenDoc, entryId);
  }
  if (!entry) return false;

  const update = { [F("guise")]: entry.id };
  if (custom) update[F("customName")] = custom;
  // Keep a pre-guise Default entry once a guise overwrites obscuredName (§3.2).
  if (!tokenDoc.getFlag(MODULE_ID, "defaultName")) {
    const def = defaultNameFor(tokenDoc);
    if (def) update[F("defaultName")] = def;
  }

  const wasHidden = isNameHidden(tokenDoc);
  if (entry.hides) {
    update[F("obscure")] = true;
    update[F("obscuredName")] = entry.presented;
    update[F("lastHidden")] = entry.id;
    // No guise yet: the randomizer hid this name at placement and left the display mode alone.
    if (!wasHidden || !tokenDoc.getFlag(MODULE_ID, "guise")) hideDisplay(tokenDoc, update);
  } else {
    update[F("obscure")] = false;
    if (wasHidden) showDisplay(tokenDoc, update);
  }

  const disp = entry.guise?.disposition;
  if (disp !== null && disp !== undefined && disp !== tokenDoc.disposition) update.disposition = disp;

  await tokenDoc.update(update);
  if (options.visage !== false) await swapVisage(tokenDoc, prevEntry?.guise, entry.guise);
  return true;
}

/** Where the quick reveal goes from the token's current entry (§5.4), or null. */
function revealTarget(tokenDoc) {
  const current = findEntry(tokenDoc, activeEntryId(tokenDoc));
  if (current?.hides) {
    const to = current.guise?.revealsTo ?? TRUE_FORM;
    return findEntry(tokenDoc, to) ? to : TRUE_FORM;
  }
  const last = tokenDoc.getFlag(MODULE_ID, "lastHidden");
  if (last && findEntry(tokenDoc, last)?.hides) return last;
  // Nothing remembered: fall back to the first entry that hides the name.
  return entriesFor(tokenDoc).find(e => e.hides)?.id ?? null;
}

async function revealGuise(tokenDoc) {
  const to = revealTarget(tokenDoc);
  if (!to) return false;
  return applyGuise(tokenDoc, to);
}

async function setDisposition(tokenDoc, disposition) {
  if (!tokenDoc || !game.user?.isGM) return;
  const value = Number(disposition);
  if (!Object.values(CONST.TOKEN_DISPOSITIONS).includes(value)) return;
  if (tokenDoc.disposition === value) return;
  await tokenDoc.update({ disposition: value });
}

// ─── Placement (§5.5) ───────────────────────────────────────────────────────────

/** Apply the actor's starting entry to a freshly placed token. */
async function applyStartGuise(tokenDoc) {
  const { start } = getGuiseConfig(guiseActorFor(tokenDoc));
  if (start === DEFAULT_ENTRY) return;
  if (start === TRUE_FORM) {
    if (isNameHidden(tokenDoc)) await applyGuise(tokenDoc, TRUE_FORM);
    return;
  }
  const ok = await applyGuise(tokenDoc, start, { visage: false });
  if (!ok) return;
  const entry = findEntry(tokenDoc, start);
  if (!entry?.guise?.visage) return;

  const token = tokenDoc.object ?? canvas?.tokens?.get(tokenDoc.id);
  if (token?.actor) {
    await swapVisage(tokenDoc, null, entry.guise);
    return;
  }
  const hookId = Hooks.on("drawToken", (t) => {
    if (t.document?.id !== tokenDoc.id) return;
    Hooks.off("drawToken", hookId);
    swapVisage(t.document, null, entry.guise).catch(err => console.error(`${LOG} Start guise Visage failed.`, err));
  });
}

export {
  applyGuise,
  applyStartGuise,
  availableVisages,
  revealGuise,
  revealTarget,
  setDisposition,
  visageApi,
  visageMissing,
  visageWarnings,
};
