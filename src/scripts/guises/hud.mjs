/* Token HUD: guise button and menu (DESIGN-GUISES §7.1, §7.2).
 *
 * The menu is not a core palette: core re-applies its active palette in `_onRender`,
 * before `renderTokenHUD` adds this button, and would throw on the missing node.
 */

import { MODULE_ID } from "../core/const.mjs";
import { getObscuredName, isNameHidden, obscureEnabled } from "../names/obscure.mjs";
import { CUSTOM_ENTRY, activeEntryId, entriesFor, getGuiseConfig, guiseActorFor } from "./data.mjs";
import { applyGuise, revealGuise, revealTarget, setDisposition, visageMissing } from "./engine.mjs";
import { GuiseEditor } from "./editor.mjs";

const esc = (s) => foundry.utils.escapeHTML(String(s ?? ""));

// Uuid of the token whose menu is open; survives HUD re-renders.
let openFor = null;

const DISPOSITIONS = [
  { key: "FRIENDLY", icon: "fa-face-smile", cls: "friendly" },
  { key: "NEUTRAL", icon: "fa-face-meh", cls: "neutral" },
  { key: "HOSTILE", icon: "fa-face-angry", cls: "hostile" },
  { key: "SECRET", icon: "fa-eye-slash", cls: "secret" },
];

function showButton(tokenDoc) {
  if (getGuiseConfig(guiseActorFor(tokenDoc)).list.length) return true;
  if (getObscuredName(tokenDoc)) return true;
  return !tokenDoc.actor?.hasPlayerOwner;
}

/** The HUD token plus any other controlled tokens, when the HUD token is among them (§5.6). */
function targetsFor(tokenDoc) {
  const controlled = canvas.tokens?.controlled?.map(t => t.document) ?? [];
  return controlled.includes(tokenDoc) ? controlled : [tokenDoc];
}

function tooltipHtml(tokenDoc) {
  const sees = isNameHidden(tokenDoc) ? getObscuredName(tokenDoc) : tokenDoc.name;
  const lines = [game.i18n.format("TR.Guise.Hud.PlayersSee", { name: `<strong>${esc(sees)}</strong>` })];
  const to = revealTarget(tokenDoc);
  const left = to
    ? game.i18n.localize(isNameHidden(tokenDoc) ? "TR.Guise.Hud.LeftReveal" : "TR.Guise.Hud.LeftHide")
    : null;
  lines.push([left, game.i18n.localize("TR.Guise.Hud.RightMenu")].filter(Boolean).join(" · "));
  return lines.join("<br>");
}

function paletteHtml(tokenDoc) {
  const active = activeEntryId(tokenDoc);
  const rows = entriesFor(tokenDoc).map(e => {
    const shown = e.presented ?? tokenDoc.name;
    const warn = e.guise && visageMissing(tokenDoc, e.guise)
      ? `<i class="fa-solid fa-triangle-exclamation tr-guise-warn" data-tooltip="${esc(game.i18n.localize("TR.Guise.Hud.VisageMissing"))}"></i>`
      : "";
    const icon = e.hides ? "fa-mask" : "fa-user";
    return `<button type="button" class="tr-guise-entry ${e.id === active ? "active" : ""}" data-entry="${esc(e.id)}">
      <i class="fa-solid ${icon} fa-fw"></i>
      <span class="tr-guise-entry-label">${esc(e.label)}</span>
      <span class="tr-guise-entry-name">${esc(shown)}</span>${warn}
    </button>`;
  }).join("");

  const disp = DISPOSITIONS.map(d => {
    const value = CONST.TOKEN_DISPOSITIONS[d.key];
    const label = game.i18n.localize(`TOKEN.DISPOSITION.${d.key}`);
    return `<button type="button" class="tr-guise-disp ${d.cls} ${tokenDoc.disposition === value ? "active" : ""}"
      data-disposition="${value}" data-tooltip="${esc(label)}" aria-label="${esc(label)}"><i class="fa-solid ${d.icon}"></i></button>`;
  }).join("");

  return `
    <div class="tr-guise-title">${esc(game.i18n.localize("TR.Guise.Hud.Title"))}</div>
    <div class="tr-guise-entries">${rows}</div>
    <div class="tr-guise-custom">
      <input type="text" class="tr-guise-custom-input" placeholder="${esc(game.i18n.localize("TR.Guise.Hud.CustomPlaceholder"))}">
      <button type="button" class="tr-guise-custom-apply" data-tooltip="${esc(game.i18n.localize("TR.Guise.Hud.CustomApply"))}"><i class="fa-solid fa-check"></i></button>
    </div>
    <div class="tr-guise-disps">
      <span class="tr-guise-disps-label">${esc(game.i18n.localize("TR.Guise.Hud.Disposition"))}</span>${disp}
    </div>
    <button type="button" class="tr-guise-edit"><i class="fa-solid fa-pen-to-square"></i> ${esc(game.i18n.localize("TR.Guise.Hud.Edit"))}</button>`;
}

async function forEachTarget(tokenDoc, fn) {
  for (const doc of targetsFor(tokenDoc)) {
    try {
      await fn(doc);
    } catch (err) {
      console.error(`${MODULE_ID} | Guise action failed for ${doc.name}.`, err);
    }
  }
}

function stop(event) {
  event.preventDefault();
  event.stopPropagation();
}

function wirePalette(palette, tokenDoc) {
  palette.addEventListener("click", async (event) => {
    const entryBtn = event.target.closest(".tr-guise-entry");
    const dispBtn = event.target.closest(".tr-guise-disp");
    const editBtn = event.target.closest(".tr-guise-edit");
    const customBtn = event.target.closest(".tr-guise-custom-apply");
    if (!entryBtn && !dispBtn && !editBtn && !customBtn) return;
    stop(event);

    if (entryBtn) {
      const id = entryBtn.dataset.entry;
      // Guise ids resolve per token; tokens without that entry are skipped (§5.6).
      await forEachTarget(tokenDoc, doc => applyGuise(doc, id));
    } else if (dispBtn) {
      await forEachTarget(tokenDoc, doc => setDisposition(doc, dispBtn.dataset.disposition));
    } else if (customBtn) {
      applyCustom(palette, tokenDoc);
    } else if (editBtn) {
      GuiseEditor.open(guiseActorFor(tokenDoc));
    }
  });

  const input = palette.querySelector(".tr-guise-custom-input");
  input?.addEventListener("keydown", (event) => {
    event.stopPropagation();
    if (event.key === "Enter") {
      event.preventDefault();
      applyCustom(palette, tokenDoc);
    }
  });
  // Clicks inside the menu must not reach the canvas or the HUD's own handlers.
  palette.addEventListener("pointerdown", (event) => event.stopPropagation());
  palette.addEventListener("contextmenu", stop);
}

async function applyCustom(palette, tokenDoc) {
  const name = palette.querySelector(".tr-guise-custom-input")?.value?.trim();
  if (!name) return;
  await forEachTarget(tokenDoc, doc => applyGuise(doc, CUSTOM_ENTRY, { customName: name }));
}

function onRenderTokenHUD(hud, html) {
  if (!game.user?.isGM) return;
  if (!obscureEnabled()) return;
  const tokenDoc = hud.document;
  if (!tokenDoc || !showButton(tokenDoc)) return;

  const root = html instanceof HTMLElement ? html : html?.[0];
  const col = root?.querySelector(".col.right");
  if (!col || col.querySelector(".tr-guise-hud")) return;

  const button = document.createElement("button");
  button.type = "button";
  button.className = "control-icon tr-guise-hud";
  button.classList.toggle("active", isNameHidden(tokenDoc));
  button.dataset.tooltipHtml = tooltipHtml(tokenDoc);
  button.innerHTML = `<i class="fa-solid fa-mask" inert></i>`;

  const palette = document.createElement("div");
  palette.className = "tr-guise-palette";
  palette.innerHTML = paletteHtml(tokenDoc);
  wirePalette(palette, tokenDoc);

  const setOpen = (open) => {
    openFor = open ? tokenDoc.uuid : null;
    palette.classList.toggle("open", open);
    button.classList.toggle("tr-guise-open", open);
    if (open) palette.style.top = `${button.offsetTop}px`;
  };

  button.addEventListener("click", async (event) => {
    stop(event);
    await forEachTarget(tokenDoc, doc => revealGuise(doc));
  });
  button.addEventListener("contextmenu", (event) => {
    stop(event);
    setOpen(!palette.classList.contains("open"));
  });

  col.append(button, palette);
  if (openFor === tokenDoc.uuid) requestAnimationFrame(() => setOpen(true));
}

function registerGuiseHud() {
  Hooks.on("renderTokenHUD", onRenderTokenHUD);
  Hooks.on("closeTokenHUD", () => { openFor = null; });
}

export {
  registerGuiseHud,
};
