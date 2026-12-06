/* Guise editor window (DESIGN-GUISES §7.3).
 */

import { MODULE_ID } from "../core/const.mjs";
import { ApplicationV2, HandlebarsApplicationMixin } from "../core/appv2.mjs";
import { getActorNameRandomizerSettings } from "../core/settings.mjs";
import { loadAdjectiveLists, loadNameDatabase } from "../names/data.mjs";
import { buildNames } from "../randomizers/workers.mjs";
import { DEFAULT_ENTRY, TRUE_FORM, getGuiseConfig, guiseNameWith, normalizeGuise, saveGuiseConfig } from "./data.mjs";
import { availableVisages, visageApi, visageWarnings } from "./engine.mjs";

const DISPOSITION_KEYS = ["FRIENDLY", "NEUTRAL", "HOSTILE", "SECRET"];

class GuiseEditor extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    classes: ["pf1-token-randomizer", "tr-guise-editor"],
    tag: "div",
    window: { title: "TR.Guise.Editor.Title", icon: "fas fa-mask", resizable: true },
    position: { width: 540, height: "auto" },
    actions: {
      addGuise: GuiseEditor.#onAdd,
      removeGuise: GuiseEditor.#onRemove,
      moveUp: GuiseEditor.#onMoveUp,
      moveDown: GuiseEditor.#onMoveDown,
      reroll: GuiseEditor.#onReroll,
      save: GuiseEditor.#onSave,
      cancel: GuiseEditor.#onCancel,
    },
  };

  static PARTS = {
    body: { template: `modules/${MODULE_ID}/src/templates/guise-editor.hbs` },
  };

  /** Open (or focus) the editor for an actor. */
  static open(actor) {
    if (!actor || !game.user?.isGM) return null;
    const id = `tr-guise-editor-${actor.id}`;
    const existing = foundry.applications.instances.get(id);
    if (existing) {
      existing.render({ force: true });
      existing.bringToFront?.();
      return existing;
    }
    const app = new GuiseEditor({ id, actor });
    app.render({ force: true });
    return app;
  }

  constructor(options = {}) {
    super(options);
    this.actor = options.actor;
    const config = getGuiseConfig(this.actor);
    this.draft = { list: foundry.utils.deepClone(config.list), start: config.start };
    this.sampleDraws = undefined;
  }

  get title() {
    return game.i18n.format("TR.Guise.Editor.TitleActor", { name: this.actor?.name ?? "" });
  }

  async #rollSample() {
    const settings = getActorNameRandomizerSettings(this.actor);
    if (!settings.enabled) {
      this.sampleDraws = null;
      return;
    }
    const [db, adjDb] = await Promise.all([loadNameDatabase(), loadAdjectiveLists()]);
    this.sampleDraws = buildNames(settings, db, adjDb, this.actor.name).draws;
  }

  async _prepareContext(options) {
    if (this.sampleDraws === undefined) await this.#rollSample();
    const visageOn = !!visageApi();
    const visages = visageOn ? availableVisages(this.actor) : [];
    const list = this.draft.list;

    const dispLabel = (k) => game.i18n.localize(`TOKEN.DISPOSITION.${k}`);
    const guiseLabel = (g, i) => g.label || g.name.text || game.i18n.format("TR.Guise.Editor.Numbered", { n: i + 1 });

    const rows = list.map((g, index) => {
      const visage = g.visage ? visages.find(v => v.id === g.visage.id) : null;
      const preview = guiseNameWith(normalizeGuise(g), this.sampleDraws);
      return {
        index,
        isFirst: index === 0,
        isLast: index === list.length - 1,
        label: g.label,
        labelPlaceholder: g.name.text || game.i18n.localize("TR.Guise.Editor.LabelPlaceholder"),
        isCustom: g.name.mode !== "real",
        text: g.name.text,
        rolled: g.name.rolled,
        rolledUseful: this.sampleDraws?.some(d => d.type === "actor") ?? false,
        preview: preview ?? game.i18n.localize("TR.Guise.Editor.RealName"),
        previewIsReal: !preview,
        modeOptions: [
          { value: "custom", label: game.i18n.localize("TR.Guise.Editor.NameCustom"), selected: g.name.mode !== "real" },
          { value: "real", label: game.i18n.localize("TR.Guise.Editor.NameReal"), selected: g.name.mode === "real" },
        ],
        dispOptions: [
          { value: "", label: game.i18n.localize("TR.Guise.Editor.DispLeave"), selected: g.disposition === null },
          ...DISPOSITION_KEYS.map(k => ({
            value: CONST.TOKEN_DISPOSITIONS[k], label: dispLabel(k), selected: g.disposition === CONST.TOKEN_DISPOSITIONS[k],
          })),
        ],
        revealOptions: [
          { value: TRUE_FORM, label: game.i18n.localize("TR.Guise.TrueForm"), selected: g.revealsTo === TRUE_FORM },
          ...list.map((o, i) => ({ value: o.id, label: guiseLabel(o, i), selected: g.revealsTo === o.id, self: i === index }))
            .filter(o => !o.self),
        ],
        visageOn,
        visageOptions: [
          { value: "", label: game.i18n.localize("TR.Guise.Editor.VisageNone"), selected: !g.visage },
          ...visages.map(v => ({
            value: v.id,
            label: `${v.label || v.id} (${game.i18n.localize(v.mode === "overlay" ? "TR.Guise.Editor.Overlay" : "TR.Guise.Editor.Identity")})`,
            selected: g.visage?.id === v.id,
          })),
          ...(g.visage && !visage ? [{ value: g.visage.id, label: game.i18n.format("TR.Guise.Editor.VisageGone", { label: g.visage.label || g.visage.id }), selected: true }] : []),
        ],
        warnings: [
          ...(visage ? visageWarnings(visage) : []).map(k => game.i18n.localize(`TR.Guise.Editor.VisageWarn.${k}`)),
          ...(visage && visage.mode === "overlay" ? [game.i18n.localize("TR.Guise.Editor.VisageWarn.Overlay")] : []),
          ...(g.visage && !visage ? [game.i18n.localize("TR.Guise.Editor.VisageWarn.Gone")] : []),
        ],
      };
    });

    return {
      rows,
      hasSample: !!this.sampleDraws,
      startOptions: [
        { value: DEFAULT_ENTRY, label: game.i18n.localize("TR.Guise.Editor.StartDefault"), selected: this.draft.start === DEFAULT_ENTRY },
        { value: TRUE_FORM, label: game.i18n.localize("TR.Guise.TrueForm"), selected: this.draft.start === TRUE_FORM },
        ...list.map((g, i) => ({ value: g.id, label: guiseLabel(g, i), selected: this.draft.start === g.id })),
      ],
    };
  }

  _onRender(context, options) {
    const root = this.element;
    root.querySelectorAll("[data-field]").forEach(el => {
      el.addEventListener("change", (event) => this.#onField(event.currentTarget));
    });
    root.querySelector(".tr-guise-start")?.addEventListener("change", (event) => {
      this.draft.start = event.currentTarget.value;
    });
  }

  #onField(el) {
    const g = this.draft.list[Number(el.dataset.index)];
    if (!g) return;
    const value = el.type === "checkbox" ? el.checked : el.value;
    switch (el.dataset.field) {
      case "label": g.label = value; break;
      case "mode": g.name.mode = value; break;
      case "text": g.name.text = value; break;
      case "rolled": g.name.rolled = value; break;
      case "disposition": g.disposition = value === "" ? null : Number(value); break;
      case "revealsTo": g.revealsTo = value; break;
      case "visage": {
        if (!value) g.visage = null;
        else {
          const v = availableVisages(this.actor).find(x => x.id === value);
          g.visage = { id: value, label: v?.label ?? g.visage?.label ?? "" };
        }
        break;
      }
      default: return;
    }
    this.render();
  }

  static #onAdd() {
    this.draft.list.push(normalizeGuise({}));
    this.render();
  }

  static #onRemove(event, target) {
    const [removed] = this.draft.list.splice(Number(target.dataset.index), 1);
    if (removed) {
      for (const g of this.draft.list) if (g.revealsTo === removed.id) g.revealsTo = TRUE_FORM;
      if (this.draft.start === removed.id) this.draft.start = DEFAULT_ENTRY;
    }
    this.render();
  }

  static #onMoveUp(event, target) {
    const i = Number(target.dataset.index);
    if (i <= 0) return;
    const list = this.draft.list;
    [list[i - 1], list[i]] = [list[i], list[i - 1]];
    this.render();
  }

  static #onMoveDown(event, target) {
    const i = Number(target.dataset.index);
    const list = this.draft.list;
    if (i >= list.length - 1) return;
    [list[i + 1], list[i]] = [list[i], list[i + 1]];
    this.render();
  }

  static async #onReroll() {
    await this.#rollSample();
    this.render();
  }

  static async #onSave() {
    const list = this.draft.list;
    for (let i = 0; i < list.length; i++) {
      const g = list[i];
      if (g.name.mode !== "real" && !g.name.text.trim()) {
        ui.notifications?.warn(game.i18n.format("TR.Guise.Notif.NeedsName", { n: i + 1 }));
        return;
      }
    }
    await saveGuiseConfig(this.actor, this.draft);
    const hud = canvas?.tokens?.hud;
    if (hud?.rendered) hud.render();
    this.close();
  }

  static #onCancel() {
    this.close();
  }
}

export {
  GuiseEditor,
};
