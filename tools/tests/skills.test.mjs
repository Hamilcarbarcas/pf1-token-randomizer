/** Dealing skill ranks (README § Skills). Skills are items in PF1 v12. */
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import { openWorld } from "../../../../tools/test-kit/world.mjs";

await openWorld("pf1-token-randomizer");
const { distributeSkillRanks } = await import("../../src/scripts/skills/logic.mjs");
const { migrateSkillConfig } = await import("../../src/scripts/migration/v14-skill-ids.mjs");

const member = (id, source, extra = {}) => ({ id, source, weight: 1, background: false, current: 0, ...extra });
const slot = (source, ids, extra = {}) => ({ id: `${source}:${ids[0]}`, source, weight: 5, memberMode: "uniform", locks: false, members: ids.map((id) => member(id, source, extra.member)), ...extra });
const ADVENTURE = (adventure) => ({ adventure, background: 0 });
const ranked = (ranks) => Object.values(ranks).filter((n) => n > 0);
const times = (n, fn) => Array.from({ length: n }, fn);

suite("dealing ranks", () => {
  const plain = (source, count) => times(count, (_, i) => slot(source, [`${source}${i}`]));

  test("spends the budget, and no skill passes the maximum", () => {
    for (const { ranks, spent } of times(30, () => distributeSkillRanks(plain("class", 5), ADVENTURE(18), 4, { weights: { class: 5 } }))) {
      assert.equal(spent, 18);
      assert.ok(Math.max(...Object.values(ranks)) <= 4);
    }
    assert.equal(distributeSkillRanks(plain("class", 2), ADVENTURE(18), 4, { weights: { class: 5 } }).spent, 8, "no room for the rest");
  });
  test("a group of weight 0 is the last resort", () => {
    const slots = [...plain("class", 2), ...plain("nonClass", 3)];
    const deal = (points) => distributeSkillRanks(slots, ADVENTURE(points), 5, { weights: { list: 0, class: 10, nonClass: 0 } }).ranks;
    for (const ranks of times(20, () => deal(10))) assert.deepEqual([ranks.class0, ranks.class1], [5, 5]);
    for (const ranks of times(20, () => deal(12))) assert.equal(ranks.nonClass0 + ranks.nonClass1 + ranks.nonClass2, 2);
  });
  test("full focus fills one skill before the next", () => {
    const options = { weights: { class: 5 }, focus: { class: 10 } };
    for (const { ranks } of times(20, () => distributeSkillRanks(plain("class", 8), ADVENTURE(12), 5, options))) {
      assert.deepEqual(ranked(ranks).sort(), [2, 5, 5]);
    }
  });
  test("a row of specialities settles on one, until nothing else has room", () => {
    const craft = slot("list", ["craft.bows", "craft.armor", "craft.traps"], { locks: true, memberMode: "weighted" });
    const options = { weights: { list: 10, class: 1 } };
    for (const { ranks } of times(20, () => distributeSkillRanks([craft, ...plain("class", 4)], ADVENTURE(20), 5, options))) {
      assert.equal(ranked({ a: ranks["craft.bows"], b: ranks["craft.armor"], c: ranks["craft.traps"] }).length, 1);
    }
    assert.equal(distributeSkillRanks([craft], ADVENTURE(15), 5, options).spent, 15, "opens the others");
  });
  test("Knowledge (any) is one row, and doesn't settle", () => {
    const knowledge = slot("list", times(10, (_, i) => `knowledge.${i}`));
    const { ranks } = distributeSkillRanks([knowledge], ADVENTURE(60), 10, { weights: { list: 5 } });
    assert.ok(ranked(ranks).length > 3);
  });
  test("background ranks go to background skills only; adventure ranks go anywhere", () => {
    const slots = [slot("class", ["appraise"], { member: { background: true } }), slot("class", ["climb"])];
    const deal = (budget) => distributeSkillRanks(slots, budget, 10, { weights: { class: 5 } });
    assert.deepEqual(deal({ adventure: 0, background: 6 }).ranks, { appraise: 6, climb: 0 });
    assert.equal(deal({ adventure: 0, background: 14 }).spent, 10, "the rest are lost");
    assert.deepEqual(deal({ adventure: 16, background: 4 }).ranks, { appraise: 10, climb: 10 });
  });
  test("added on top, a skill still stops at its maximum", () => {
    const slots = [slot("class", ["climb"], { member: { current: 3 } }), slot("class", ["swim"])];
    assert.deepEqual(distributeSkillRanks(slots, ADVENTURE(7), 5, { weights: { class: 5 } }, true).ranks, { climb: 5, swim: 5 });
  });
});

suite("old skill ids", () => {
  test("are renamed once, without doubles", () => {
    const next = migrateSkillConfig({ entries: [{ key: "kar", weight: 3 }, { key: "crf" }, { key: "craft" }, { key: "knowledge:any" }], excluded: ["per", "perception", "umd"], focus: { list: 1 } });
    assert.deepEqual(next, { entries: [{ key: "knowledge.arcana", weight: 3 }, { key: "craft" }, { key: "knowledge:any" }], excluded: ["perception", "useMagicDevice"], focus: { list: 1 } });
    assert.equal(migrateSkillConfig(next), null);
  });
});
