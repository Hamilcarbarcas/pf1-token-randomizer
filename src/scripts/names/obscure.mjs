/* Obscured-name gate and display helpers.
 *
 * Real-name-primary model: `token.name` is always the true name; users without at
 * least Observer permission are shown the stored obscured name at display time, per
 * client. Every surface funnels through `shouldObscure`.
 */

import { MODULE_ID } from "../core/const.mjs";

const SETTING = "enable-obscured-npc-names";

function obscureEnabled() {
  return game.settings.get(MODULE_ID, SETTING);
}

/** The obscured name stored on a token, or "" when none/blank. */
function getObscuredName(tokenDoc) {
  return tokenDoc?.getFlag?.(MODULE_ID, "obscuredName") || "";
}

/** Whether the token currently presents a name other than its real one (permission aside). */
function isNameHidden(tokenDoc) {
  return !!tokenDoc?.getFlag?.(MODULE_ID, "obscure") && !!getObscuredName(tokenDoc);
}

/**
 * Whether `user` should see `tokenDoc`'s obscured name instead of its real one: the
 * feature is on, the token is hidden (§isNameHidden), and the user lacks Observer on
 * the token's actor. GMs always hold Observer.
 */
function shouldObscure(tokenDoc, user = game.user) {
  if (!tokenDoc) return false;
  if (!obscureEnabled()) return false;
  if (!isNameHidden(tokenDoc)) return false;
  const actor = tokenDoc.actor;
  if (!actor) return false;
  return !actor.testUserPermission(user, "OBSERVER");
}

/** Resolve a chat message's speaker to its TokenDocument, or null. */
function speakerToken(message) {
  const speaker = message?.speaker;
  if (!speaker?.token) return null;
  const scene = speaker.scene ? game.scenes.get(speaker.scene) : null;
  return scene?.tokens.get(speaker.token) ?? null;
}

/** The name `user` should see for `tokenDoc` right now. */
function getDisplayName(tokenDoc, user = game.user) {
  if (!tokenDoc) return "";
  return shouldObscure(tokenDoc, user) ? getObscuredName(tokenDoc) : (tokenDoc.name ?? "");
}

/** A chat speaker resolved to the name `user` should see right now. */
function getSpeakerDisplayName(speaker, user = game.user) {
  const scene = speaker?.scene ? game.scenes.get(speaker.scene) : null;
  const tokenDoc = speaker?.token && scene ? scene.tokens.get(speaker.token) : null;
  if (tokenDoc && shouldObscure(tokenDoc, user)) return getObscuredName(tokenDoc);
  return speaker?.alias ?? tokenDoc?.name ?? "";
}

// ─── Chat stamp (DESIGN-GUISES §8) ──────────────────────────────────────────────
// A message records, per token it names, what non-observers saw when it was posted:
// the presented name, or null for "the real name was showing". An array, because
// uuid keys contain dots.

const MENTION_SELECTOR = "[data-uuid], [data-token-uuid]";

/** The stamp entry for `uuid`: a string, null, or undefined when the message has none. */
function stampEntry(message, uuid) {
  const list = message?.getFlag?.(MODULE_ID, "shownAs");
  if (!Array.isArray(list)) return undefined;
  const hit = list.find(e => e?.uuid === uuid);
  return hit ? (hit.name ?? null) : undefined;
}

/**
 * The name `user` should see for `tokenDoc` inside `message`: what was shown when the
 * message was posted, falling back to the current name for unstamped messages.
 */
function getMessageDisplayName(message, tokenDoc, user = game.user) {
  if (!tokenDoc) return "";
  if (!obscureEnabled()) return tokenDoc.name ?? "";
  const actor = tokenDoc.actor;
  if (!actor || actor.testUserPermission(user, "OBSERVER")) return tokenDoc.name ?? "";
  const entry = stampEntry(message, tokenDoc.uuid);
  if (entry === undefined) return getDisplayName(tokenDoc, user);
  return entry ?? tokenDoc.name ?? "";
}

/** Tokens named by a message: its speaker plus uuid-tagged mentions in its content. */
function mentionedTokens(message) {
  const docs = new Map();
  const speaker = speakerToken(message);
  if (speaker) docs.set(speaker.uuid, speaker);
  const content = message.content;
  if (content && content.includes("uuid")) {
    const tpl = document.createElement("template");
    tpl.innerHTML = content;
    for (const el of tpl.content.querySelectorAll(MENTION_SELECTOR)) {
      const uuid = el.dataset.uuid ?? el.dataset.tokenUuid;
      if (!uuid || docs.has(uuid) || !uuid.includes(".Token.")) continue;
      let doc = null;
      try { doc = fromUuidSync(uuid); } catch { doc = null; }
      if (doc?.documentName === "Token") docs.set(uuid, doc);
    }
  }
  return [...docs.values()];
}

/** Build the stamp for a message about to be created. Player-owned tokens are skipped. */
function buildStamp(message) {
  const out = [];
  for (const doc of mentionedTokens(message)) {
    if (doc.actor?.hasPlayerOwner) continue;
    out.push({ uuid: doc.uuid, name: isNameHidden(doc) ? getObscuredName(doc) : null });
  }
  return out;
}

/** Redraw every on-screen place this token's name was substituted. */
function refreshObscuredSurfaces(tokenDoc) {
  const sceneId = tokenDoc.parent?.id;
  // Besides the speaker header, other modules print the name inside a message keyed by the
  // token's uuid: attack-card targets carry `data-uuid`, astora name tags `data-token-uuid`.
  const uuid = CSS.escape(tokenDoc.uuid);
  const mentions = `[data-uuid="${uuid}"], [data-token-uuid="${uuid}"]`;
  // Only messages already in a log. `updateMessage` would insert any that are not.
  for (const log of [ui.chat, ui.chat?.popout]) {
    if (!log?.rendered) continue;
    for (const li of log.element.querySelectorAll(".message[data-message-id]")) {
      const message = game.messages.get(li.dataset.messageId);
      if (!message) continue;
      const speaker = message.speaker;
      const spoke = speaker?.token === tokenDoc.id && speaker.scene === sceneId;
      if (spoke || li.querySelector(mentions)) log.updateMessage(message);
    }
  }

  const combat = ui.combat?.viewed;
  if (combat?.combatants.some(c => c.tokenId === tokenDoc.id && c.sceneId === sceneId)) ui.combat.render();

  // Both flags: the nameplate hook may have forced the nameplate visible, and only
  // `refreshState` resets that before `refreshNameplate` writes the real name into it.
  tokenDoc.object?.renderFlags.set({ refreshState: true, refreshNameplate: true });
}

export {
  buildStamp,
  getDisplayName,
  getMessageDisplayName,
  getObscuredName,
  getSpeakerDisplayName,
  isNameHidden,
  obscureEnabled,
  refreshObscuredSurfaces,
  shouldObscure,
  speakerToken,
  stampEntry,
};
