/** Scores, coins, challenge ratings and name files. */
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import { expectLog, openWorld, setting } from "../../../../tools/test-kit/world.mjs";

await openWorld("pf1-token-randomizer");
game.settings.register("pf1-token-randomizer", "custom-stat-methods", { scope: "world", type: Array, default: [] });
const { assignScoresWithConstraints, generateScores, getAllStatMethods } = await import("../../src/scripts/core/stats.mjs");
const { denominationCounts, poolToCp, cpToCoins } = await import("../../src/scripts/core/coins.mjs");
const { encounterCR, treasureForCR, xpForCR } = await import("../../src/scripts/core/cr.mjs");
const { distributeLines, reallocateCoin, splitCurrency, totalOfSplit } = await import("../../src/scripts/encounter/distribute.mjs");
const { treasureShortfall } = await import("../../src/scripts/encounter/wealth.mjs");
const { namesToTSV, parseNameFile } = await import("../../src/scripts/names/data.mjs");

const ABILITIES = ["str", "dex", "con", "int", "wis", "cha"];
const ELITE = [15, 14, 13, 12, 11, 8];
const times = (n, fn) => Array.from({ length: n }, fn);

suite("ability scores", () => {
  test("every score is used once when they all fit", () => {
    for (const result of times(50, () => assignScoresWithConstraints(ELITE, {}))) {
      assert.deepEqual(Object.values(result).sort((a, b) => b - a), ELITE);
      assert.deepEqual(Object.keys(result).sort(), [...ABILITIES].sort());
    }
  });
  test("each stays in its range, clamped when nothing fits", () => {
    const limits = { str: { min: 16, max: 18 }, int: { min: 3, max: 6 }, dex: { min: 13, max: 14 } };
    for (const result of times(50, () => assignScoresWithConstraints(ELITE, limits))) {
      assert.equal(result.str, 16);
      assert.equal(result.int, 6);
      assert.ok(result.dex >= 13 && result.dex <= 14);
    }
  });
  test("higher priorities take the higher scores, but never outside their range", () => {
    const priorities = { con: 6, wis: 5, str: 4 };
    for (const result of times(50, () => assignScoresWithConstraints(ELITE, { wis: { min: 3, max: 12 } }, true, priorities))) {
      assert.deepEqual([result.con, result.wis, result.str], [15, 12, 14]);
    }
  });
  test("the methods: fixed arrays, dice, and the GM's own", async () => {
    assert.deepEqual(await generateScores("elite"), ELITE);
    assert.deepEqual(await generateScores("standard"), [13, 12, 11, 10, 9, 8]);
    assert.deepEqual(await generateScores("champion"), [18, 17, 14, 13, 10, 9]);
    for (const scores of await Promise.all(times(50, () => generateScores("random-extreme")))) assert.ok(scores.includes(18) && scores.every((n) => n >= 3 && n <= 18));
    setting("pf1-token-randomizer.custom-stat-methods", [{ id: "mine", type: "array", label: "Mine", values: [9, 9, 9, 9, 9, 9] }, { id: "short", type: "array", values: [1, 2] }]);
    assert.deepEqual(await generateScores("mine"), [9, 9, 9, 9, 9, 9]);
    assert.equal("short" in getAllStatMethods(), false);
    assert.deepEqual(await generateScores("deleted"), [10, 10, 10, 10, 10, 10]);
  });
});

suite("coins", () => {
  test("the weights are counts of coins, and no copper is lost", () => {
    // 111 cp a set of one gold, one silver and one copper.
    assert.deepEqual(denominationCounts(1110, { gp: 1, sp: 1, cp: 1 }), { pp: 0, gp: 10, sp: 10, cp: 10 });
    assert.deepEqual(denominationCounts(12345, { gp: 1 }), { pp: 0, gp: 123, sp: 0, cp: 45 });
    for (const cp of [1, 99, 1001, 98765]) assert.equal(poolToCp(denominationCounts(cp, { pp: 3, gp: 5, sp: 2, cp: 1 }, { randomness: 1 })), cp);
  });
  test("a split hands out the whole purse, in coins no larger than it held", () => {
    for (const mode of ["even", "random", "byCR"]) {
      const split = splitCurrency({ gp: 100, cp: 1 }, ["a", "b", "c"], mode, { weights: { a: 1, b: 2 } });
      assert.equal(totalOfSplit(split), 10001, mode);
      assert.ok(Object.values(split).every((coins) => coins.pp === 0), mode);
    }
    assert.deepEqual(splitCurrency({ gp: 10 }, ["a", "b"]), { a: { pp: 0, gp: 5, sp: 0, cp: 0 }, b: { pp: 0, gp: 5, sp: 0, cp: 0 } });
    const byCR = splitCurrency({ gp: 90 }, ["a", "b"], "byCR", { weights: { a: 1, b: 2 } });
    assert.deepEqual([byCR.a.gp, byCR.b.gp], [30, 60]);
  });
  test("the share of a token that is gone goes to the others", () => {
    const { split, moved } = reallocateCoin({ a: { gp: 1 }, b: { gp: 1 }, c: { gp: 2 } }, ["c"]);
    assert.deepEqual([split.a.gp, split.b.gp, moved], [2, 2, 200]);
    assert.equal("c" in split, false);
  });
  test("change", () => assert.deepEqual(cpToCoins(1234, "gp"), { pp: 0, gp: 12, sp: 3, cp: 4 }));
  test("items go around evenly, or all to one", () => {
    const lines = [{ id: 1 }, { id: 2 }, { id: 3 }];
    assert.deepEqual(distributeLines(lines, ["a", "b"], "even"), { 1: "a", 2: "b", 3: "a" });
    assert.deepEqual(distributeLines(lines, ["a", "b"], "all", { target: "b" }), { 1: "b", 2: "b", 3: "b" });
  });
});

suite("an encounter's worth", () => {
  // Core Rulebook tables 12-2 and 12-5.
  test("XP adds up to the encounter's CR", () => {
    assert.deepEqual([xpForCR(1), xpForCR(5), xpForCR(0.5)], [400, 1600, 200]);
    assert.equal(encounterCR([3, 3]).cr, 5);
    assert.equal(encounterCR([1, 1]).cr, 3);
    assert.equal(encounterCR([4, 0.5]).cr, 4);
    assert.equal(encounterCR([]).cr, null);
    expectLog(/built-in XP ladder/);
  });
  test("treasure per encounter by pace", () => {
    assert.deepEqual(["slow", "medium", "fast"].map((pace) => treasureForCR(7, pace)), [1750, 2600, 3900]);
    assert.equal(treasureForCR(0.5), 130);
    assert.equal(treasureForCR(0), 0);
  });
  test("what the creatures carry comes off the budget", () => {
    assert.deepEqual(treasureShortfall(1000, 300), { budget: 1000, carried: 300, toGenerate: 700, overFunded: 0 });
    assert.equal(treasureShortfall(100, 300).toGenerate, 0);
    assert.equal(treasureShortfall(100, 300).overFunded, 200);
  });
});

suite("name files", () => {
  const file = (name, text) => ({ name, text: async () => text });
  test("CSV, TSV and JSON; no type is a given name", async () => {
    const expected = [{ name: "Aldric", type: "given", race: "Human", region: "Heartlands", gender: "Male" }, { name: "Thorne", type: "surname", race: "Human", region: "", gender: "" }];
    const csv = "Name,Type,Race,Region,Gender\r\nAldric,,Human,Heartlands,Male\r\nThorne,Surname,Human,,\r\n";
    assert.deepEqual(await parseNameFile(file("n.csv", csv)), expected);
    assert.deepEqual(await parseNameFile(file("n.json", JSON.stringify({ names: expected }))), expected);
    assert.deepEqual(await parseNameFile(file("n.tsv", namesToTSV(expected))), expected, "an export imports");
    await assert.rejects(parseNameFile(file("n.csv", "a,b\n1,2")), /'name' column/);
  });
});
