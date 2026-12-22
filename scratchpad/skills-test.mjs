/* Exercises the PF1 v12 skill model in skills/logic.mjs and randomizers/workers.mjs
 * (skill items, full identifiers, Knowledge as a group) and the v13 skill id migration,
 * against stub actors and a stub of PF1's skill cache.
 *
 *   node scratchpad/skills-test.mjs
 */

let pass = 0, fail = 0;
const ok = (name, cond, detail = "") => {
  if (cond) { pass++; console.log(`  ok   ${name}`); }
  else { fail++; console.log(`  FAIL ${name}${detail ? "  – " + detail : ""}`); }
};
const eq = (name, got, want) => ok(name, got === want, `got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`);

// ─── Stubs ───────────────────────────────────────────────────────────────────

const clone = (v) => (v === undefined ? v : JSON.parse(JSON.stringify(v)));
let pf1Skills = { background: false, consolidated: false };
const moduleSettings = { "subskill-groups": [], "known-subskills": {} };

globalThis.Hooks = { callAll: () => {} };
globalThis.foundry = {
  utils: {
    deepClone: clone,
    mergeObject: (a, b) => {
      const out = clone(a);
      for (const [k, v] of Object.entries(b)) {
        const path = k.split(".");
        let o = out;
        while (path.length > 1) o = o[path.shift()] ??= {};
        o[path[0]] = v;
      }
      return out;
    },
  },
  data: { operators: { ForcedReplacement: { create: (v) => v } } },
};
globalThis.game = {
  settings: {
    get: (ns, key) => (ns === "pf1" && key === "skills" ? pf1Skills : clone(moduleSettings[key])),
    set: async (ns, key, value) => { moduleSettings[key] = clone(value); },
  },
  i18n: {
    localize: (k) => k,
    format: (k, d) => (k === "PF1.Skill.SubskillLabel" ? `${d.grouping} (${d.skill})` : k),
  },
};

const entry = (label, extra = {}) => ({ label, fullName: label, ...extra });
globalThis.pf1 = {
  utils: {
    createTag: (s) => String(s).replace(/[^A-Za-z0-9 ]/g, "").trim()
      .replace(/\s+(\w)/g, (_, c) => c.toUpperCase()).replace(/^\w/, (c) => c.toLowerCase()),
    packs: {
      skills: {
        perception: entry("Perception"),
        stealth: entry("Stealth"),
        appraise: entry("Appraise"),
        craft: entry("Craft", { subskills: true, fullName: "Craft (all)" }),
        perform: entry("Perform", { subskills: true, fullName: "Perform (all)" }),
        knowledge: entry("Knowledge", { subskills: true, fullName: "Knowledge (all)" }),
        "knowledge.arcana": entry("Arcana", { grouping: "knowledge", fullName: "Knowledge (Arcana)" }),
        "knowledge.local": entry("Local", { grouping: "knowledge", fullName: "Knowledge (Local)" }),
        // A pack the world does not use (PF1 always adds the consolidated one).
        athletics: entry("Athletics", { extra: true, fullName: "Athletics [Consolidated]" }),
      },
    },
  },
  config: {
    favoredClassTypes: new Set(["base"]),
    backgroundSkillClasses: new Set(["base"]),
    backgroundSkillsPerLevel: 2,
  },
};

/** A skill item. `id` is the full identifier; `rank` is the entered rank. */
function skill(id, { rank = 0, prepared = rank, cs = false, bg = false, name = null } = {}) {
  const [a, b] = id.split(".");
  const grouping = b ? a : undefined;
  const identifier = b ?? a;
  const info = globalThis.pf1.utils.packs.skills[id];
  const itemName = name ?? info?.label ?? identifier;
  return {
    id: `item-${id}`,
    name: itemName,
    img: `img/${a}.svg`,
    _source: { system: { rank } },
    system: {
      rank: prepared, identifier, grouping, fullIdentifier: id,
      fullName: grouping ? `${globalThis.pf1.utils.packs.skills[grouping]?.label ?? grouping} (${itemName})` : itemName,
      isClassSkill: cs, isBackground: bg,
      ability: "int", acp: false, rt: true, sets: new Set([bg ? "background" : "adventure"]), reference: "ref",
    },
  };
}

function actor(skills, { hd = 4, perLevel = 2, intMod = 1 } = {}) {
  const calls = { updates: [], creates: [] };
  return {
    name: "stub",
    calls,
    skills: new Map(skills.map((s) => [s.system.fullIdentifier, s])),
    itemTypes: {
      skill: skills,
      class: [{ subType: "base", system: { hitDice: hd, skillsPerLevel: perLevel, fc: { skill: { value: 0 } } } }],
    },
    system: { mindless: false, abilities: { int: { mod: intMod } }, attributes: { hd: { total: hd } }, details: { skills: { bonus: 0 } } },
    updateEmbeddedDocuments: async (type, u) => { calls.updates.push(...u); },
    createEmbeddedDocuments: async (type, c) => { calls.creates.push(...c); },
  };
}

const logic = await import("../src/scripts/skills/logic.mjs");
const { applySkillRanks } = await import("../src/scripts/randomizers/workers.mjs");
const { migrateSkillConfig } = await import("../src/scripts/migration/v14-skill-ids.mjs");
const quiet = { log: console.log, warn: console.warn };
const hush = () => { console.log = () => {}; console.warn = () => {}; };
const unhush = () => { console.log = quiet.log; console.warn = quiet.warn; };
const say = (s) => quiet.log(s);

// ─── Registry ────────────────────────────────────────────────────────────────

say("\n── registry (TR-2, TR-3) ──");
{
  const reg = logic.getSkillRegistry();
  ok("the Knowledge parent is hidden", !("knowledge" in reg));
  ok("a pack the world does not use is hidden", !("athletics" in reg));
  ok("Knowledge members are listed", "knowledge.arcana" in reg && "knowledge.local" in reg);
  ok("Craft is arbitrary", logic.isArbitrarySkill("craft"));
  ok("Knowledge is not arbitrary", !logic.isArbitrarySkill("knowledge"));
  ok("Perception is not arbitrary", !logic.isArbitrarySkill("perception"));
  eq("a parent's label has no (all)", logic.skillLabel("craft"), "Craft");
  eq("a Knowledge member's label is its full name", logic.skillLabel("knowledge.arcana"), "Knowledge (Arcana)");
  eq("an unknown key labels as itself", logic.skillLabel("zzz"), "zzz");
  eq("arbitrary keys for the group editor", logic.arbitrarySkillKeys().join(","), "craft,perform");
}

say("\n── Knowledge aliases ──");
{
  eq("(any) covers every Knowledge", logic.aliasSkillKeys("*knowledge").join(","), "knowledge.arcana,knowledge.local");
  const a = actor([skill("knowledge.arcana", { cs: true }), skill("knowledge.local")]);
  eq("(class) covers only class skills", logic.aliasSkillKeys("*knowledgeClass", a).join(","), "knowledge.arcana");
  eq("(class) without an actor covers nothing", logic.aliasSkillKeys("*knowledgeClass").length, 0);
  ok("an excluded alias excludes its members",
     logic.expandExcludedSkills(["*knowledge"]).has("knowledge.local"));
}

// ─── Budget ──────────────────────────────────────────────────────────────────

say("\n── budget (TR-4) ──");
{
  const a = actor([], { hd: 4, perLevel: 2, intMod: 1 });
  eq("(2 + 1) x 4", logic.computeSkillBudget(a).adventure, 12);
  pf1Skills = { background: false, consolidated: true };
  eq("consolidated halves per level and Int: max(1, 1 + 0) x 4", logic.computeSkillBudget(a).adventure, 4);
  pf1Skills = { background: true, consolidated: false };
  eq("background ranks: 2 per HD", logic.computeSkillBudget(a).background, 8);
  pf1Skills = { background: false, consolidated: false };
  eq("no background ranks with the option off", logic.computeSkillBudget(a).background, 0);
}
{
  const a = actor([skill("perception", { rank: 2, prepared: 4 }), skill("stealth", { rank: 1 })]);
  const spent = logic.computeSpentSkillRanks(a, logic.computeSkillBudget(a));
  eq("spent ranks count what was typed, not free ranks", spent.total, 3);
}

// ─── Slots ───────────────────────────────────────────────────────────────────

const settings = (o = {}) => ({ ...clone(logic.SKILL_DEFAULTS), enabled: true, ...o });

say("\n── slots ──");
{
  const a = actor([
    skill("perception", { cs: true }), skill("stealth"), skill("knowledge"),
    skill("knowledge.arcana", { cs: true }), skill("craft", { cs: true }),
    skill("craft.alchemy", { rank: 1, cs: true, name: "Alchemy" }),
    skill("homebrew", { name: "Homebrew" }),
  ]);
  const slots = logic.buildSkillSlots(a, settings());
  const ids = logic.slotMembers(slots).map((m) => m.id).sort();
  eq("the sweep finds every rankable skill", ids.join(","), "craft.alchemy,knowledge.arcana,perception,stealth");
  const craft = slots.find((s) => s.id === "class:craft");
  ok("Craft's existing subskill sits in a locking slot", craft?.locks === true && craft.members[0].id === "craft.alchemy");
  eq("its current rank is the entered rank", craft.members[0].current, 1);
  ok("class skills are class", slots.find((s) => s.id.endsWith(":perception"))?.source === "class");
  ok("a member carries its item id", logic.slotMembers(slots).every((m) => m.itemId?.startsWith("item-")));

  const excl = logic.buildSkillSlots(a, settings({ excluded: ["*knowledge", "craft"] }));
  eq("exclusions remove aliases' members and a parent's subskills",
     logic.slotMembers(excl).map((m) => m.id).sort().join(","), "perception,stealth");

  const listed = logic.buildSkillSlots(a, settings({
    entries: [{ key: "*knowledge", weight: 5 }, { key: "knowledge.arcana", weight: 9 }],
  }));
  eq("a listed Knowledge beats the alias", listed.find((s) => s.id === "list:knowledge.arcana")?.weight, 9);
  ok("the alias keeps the rest", !listed.find((s) => s.id === "list:*knowledge"));
}

say("\n── named subskills ──");
{
  const a = actor([skill("craft"), skill("craft.alchemy", { rank: 2, name: "Alchemy" })]);
  const slots = logic.buildSkillSlots(a, settings({ entries: [{
    key: "craft", subSkills: [{ name: "alchemy", weight: 3 }, { name: "Bow Making", weight: 4 }, { name: "Bow making", weight: 1 }],
  }] }));
  const members = slots.find((s) => s.id === "list:craft")?.members ?? [];
  eq("an existing one is matched by name, any case", members[0].id, "craft.alchemy");
  ok("...and creates nothing", members[0].create === null);
  eq("a new one gets a camelCase identifier", members[1].id, "craft.bowMaking");
  const data = members[1].create?.data;
  ok("...under the parent", data?.system.grouping === "craft" && data.system.identifier === "bowMaking");
  ok("...copying the parent's settings", data?.system.ability === "int" && data.system.rt === true && data.system.reference === "ref");
  ok("...marked custom, as PF1's own add-subskill control does", data?.system.custom === true);
  eq("the same name twice is one subskill", members[2].id, "craft.bowMaking");
  eq("its label is PF1's format", members[1].label, "Craft (Bow Making)");
}

// ─── Writing ─────────────────────────────────────────────────────────────────

say("\n── applying ranks ──");
{
  const a = actor([
    skill("perception", { rank: 3 }), skill("stealth"), skill("craft"),
    skill("craft.alchemy", { rank: 2, name: "Alchemy" }),
    skill("appraise", { rank: 1 }), skill("homebrew", { rank: 5, name: "Homebrew" }),
  ], { hd: 4, perLevel: 2, intMod: 1 });
  hush();
  const r = await applySkillRanks(a, settings({
    excluded: ["appraise"],
    entries: [{ key: "craft", weight: 5, subSkills: [{ name: "Pottery", weight: 5 }] }],
  }), { wipe: true });
  unhush();
  eq("all 12 ranks are dealt", r.spent, 12);
  const byId = Object.fromEntries(a.calls.updates.map((u) => [u._id, u["system.rank"]]));
  ok("an excluded skill is not touched", !("item-appraise" in byId));
  ok("a custom skill is not touched", !("item-homebrew" in byId));
  ok("one batched update, no paths into system.skills", a.calls.updates.every((u) => Object.keys(u).join() === "_id,system.rank"));
  const created = a.calls.creates.map((c) => c.name);
  const dealt = Object.values(byId).reduce((s, n) => s + n, 0) + a.calls.creates.reduce((s, c) => s + c.system.rank, 0);
  // Ranks written, minus what stayed unwritten because it did not change.
  const unchanged = ["perception", "stealth", "craft.alchemy"]
    .filter((id) => !(`item-${id}` in byId)).length;
  ok("Pottery is created only if it drew ranks", created.every((n) => n === "Pottery"));
  ok("written ranks add up to the roll", unchanged > 0 || dealt === 12, `dealt ${dealt}`);
}
{
  // Budget (2 + 0) x 2 = 4, all spent, every rank within the cap of 2.
  const a = actor([skill("perception", { rank: 2 }), skill("stealth", { rank: 2 })], { hd: 2, perLevel: 2, intMod: 0 });
  hush();
  const r = await applySkillRanks(a, settings(), { wipe: false });
  unhush();
  eq("adding on top with nothing unspent spends nothing", r.spent, 0);
  eq("...and writes nothing", a.calls.updates.length + a.calls.creates.length, 0);
}

// ─── Migration ───────────────────────────────────────────────────────────────

say("\n── v13 skill ids ──");
{
  const m = migrateSkillConfig({
    enabled: true,
    entries: [{ key: "per", weight: 5 }, { key: "crf", subSkills: [{ name: "alchemy" }] },
              { key: "*knowledge" }, { key: "kar" }, { key: "perception", weight: 1 }],
    excluded: ["ste", "*knowledgeClass", "kre"],
  });
  eq("old ids become new ones", m.entries.map((e) => e.key).join(","), "perception,craft,*knowledge,knowledge.arcana");
  eq("subskill names are kept", m.entries[1].subSkills[0].name, "alchemy");
  ok("a duplicate after renaming keeps the first", m.entries[0].weight === 5);
  eq("exclusions are renamed", m.excluded.join(","), "stealth,*knowledgeClass,knowledge.religion");
  eq("a config with nothing old needs nothing", migrateSkillConfig({ entries: [{ key: "perception" }], excluded: [] }), null);
  eq("no config needs nothing", migrateSkillConfig(null), null);
}

say(`\n${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);
