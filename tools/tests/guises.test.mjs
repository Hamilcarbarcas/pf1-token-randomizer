/** The names a token is built with, and what a guise makes of them (README § Name, § Guises). */
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import { openWorld } from "../../../../tools/test-kit/world.mjs";

await openWorld("pf1-token-randomizer");
const { buildNames } = await import("../../src/scripts/randomizers/workers.mjs");
const { guiseNameWith, normalizeGuise } = await import("../../src/scripts/guises/data.mjs");

const DB = { names: [
  { name: "Aldric", type: "given", race: "Human", region: "Heart", gender: "Male" },
  { name: "Mira", type: "given", race: "Human", region: "Heart", gender: "Female" },
  { name: "Bromli", type: "given", race: "Dwarf", region: "Peak", gender: "Male" },
  { name: "Thorne", type: "surname", race: "Human", region: "Heart", gender: "" },
] };
const LISTS = { lists: { mood: ["Stoic"], other: ["Silly"] } };
const build = (...segments) => buildNames({ segments }, DB, LISTS, "Lycanthrope");
const stoic = { type: "adjective", lists: [{ list: "mood", weight: 5 }] };

suite("names", () => {
  test("segments join in order; empty ones leave no gap", () => {
    assert.equal(build(stoic, { type: "static", text: "  " }, { type: "actor" }, { type: "static", text: "the Bold" }).real, "Stoic Lycanthrope the Bold");
  });
  test("roster filters narrow by race, region and gender; Given + Surname draws one of each", () => {
    const roster = (filter, nameType) => ({ type: "database", nameType, filters: [{ weight: 5, ...filter }] });
    for (let i = 0; i < 20; i++) {
      assert.equal(build(roster({ race: "Human", gender: "Male" })).real, "Aldric");
      assert.equal(build(roster({ region: "Peak" })).real, "Bromli");
    }
    assert.equal(build(roster({ race: "Dwarf" }, "surname")).real, "");
    assert.match(build(roster({ race: "Human" }, "both")).real, /^(Aldric|Mira) Thorne$/);
  });
  test("each part shows in the real name, the obscured one, or both", () => {
    const { real, obscured } = build(stoic, { type: "actor", obscure: "dm", obscuredText: "Wolf" }, { type: "static", text: "Prime", obscure: "dm" }, { type: "static", text: "(tame)", obscure: "obscured" });
    assert.equal(real, "Stoic Lycanthrope Prime");
    assert.equal(obscured, "Stoic Wolf (tame)");
  });
});

suite("guises", () => {
  const { draws } = build(stoic, { type: "actor", obscure: "dm" }, { type: "static", text: "Prime", obscure: "dm" });
  const guise = (name) => normalizeGuise({ name });
  test("keep the rolled parts around the guise's name, without the real-only ones", () => {
    assert.equal(guiseNameWith(guise({ mode: "custom", text: "Wolf" }), draws), "Stoic Wolf");
    assert.equal(guiseNameWith(guise({ mode: "custom", text: "Wolf", rolled: false }), draws), "Wolf");
  });
  test("use the text as typed when there is no Actor Name part to replace", () => {
    assert.equal(guiseNameWith(guise({ mode: "custom", text: "Wolf" }), build(stoic).draws), "Wolf");
    assert.equal(guiseNameWith(guise({ mode: "custom", text: "Wolf" }), undefined), "Wolf");
  });
  test("a real-name guise hides nothing", () => assert.equal(guiseNameWith(guise({ mode: "real", text: "Wolf" }), draws), null));
});
