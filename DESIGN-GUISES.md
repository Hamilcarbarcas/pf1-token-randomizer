# Guises – Design Record

Internal dev record and build plan for the Guises feature. Not shipped, not user-facing.
Status: **built 2026-12-03 (all phases), not yet exercised in Foundry.** See §13. Code comments should cite this file as
`DESIGN-GUISES §n`. The rest of the module's record is [DESIGN.md](DESIGN.md).

---

## 1. Goal

One place to set up, and one click to switch, how players see a token. Almost every
piece already exists. The feature consolidates them and adds the one missing link:
presented names that keep the name randomizer's rolled parts.

Two cases drive the design:

- **Lycanthrope in wolf form.** The party meets "Stoic Wolf", neutral. It attacks and
  turns hostile, still a wolf. A round later they realize what it is, and it becomes
  "Stoic Lycanthrope", still wearing wolf art.
- **Hooded bugbear.** "Hooded Figure", neutral, cloaked art. On the reveal it drops the
  cloak: bugbear art, hostile, named "Bugbear" (or "Grukk the Bugbear" if the roster
  name is real-only).

A token can have several guises (§11.1). The feature replaces the mask button on the
token HUD (§7.1) and adds a menu next to it.

## 2. What exists today

| Piece | Where | What it gives Guises |
|---|---|---|
| Obscured name flags `obscure` + `obscuredName` | token flags | The presented name. Unchanged as storage (§3.4) |
| `shouldObscure` gate | [main.mjs:297](src/scripts/main.mjs#L297) | Every display surface already asks it: chat header, combat tracker, hover nameplate, astora name tags, party-tablets, lighting readout, roll-requests, critical-effects |
| Mask HUD button + `toggleObscure` | [main.mjs:177-230](src/scripts/main.mjs#L177-L230) | The reveal, including the display-mode raise and `revealedFrom` restore |
| `refreshObscuredSurfaces` | [main.mjs:253](src/scripts/main.mjs#L253) | Re-renders chat, tracker and nameplate when the flags change |
| Name builder, per-component visibility | [workers.mjs:108-126](src/scripts/randomizers/workers.mjs#L108-L126) | Builds the real and obscured names in one pass. **Keeps only the two finished strings**, not the draws |
| Visage 4.6.3 (server, v13) | `game.modules.get("visage").api` | Art, scale, ring, light, portrait, transition effects |

## 3. Model

### 3.1 A guise

A guise is one presentation, defined on the actor:

| Field | Values | Meaning |
|---|---|---|
| `id` | random id | Stable reference |
| `label` | text | GM-facing, e.g. "Wolf form". Shown in the menu |
| `name.mode` | `"custom"` / `"real"` | Custom: players see `name.text`. Real: players see the token's real name (no obscuring) |
| `name.text` | text | The presented noun, e.g. "Wolf" |
| `name.rolled` | bool, default true | Keep the token's rolled name parts around the noun (§4.2) |
| `disposition` | `null` or a `CONST.TOKEN_DISPOSITIONS` value | Set on apply. `null` leaves it alone |
| `visage` | `null` or `{ id, label }` | Visage to apply. `label` is kept so a deleted Visage can still be named in a warning |
| `revealsTo` | guise id, or `"true"` | Where the quick reveal goes from this guise (§5.4) |

`name.mode: "real"` exists for the lycanthrope's second stage: the name is revealed but
the wolf art stays. Without it, "revealed" and "base token art" would be the same thing.

### 3.2 Built-in entries

- **True form.** Real name, no guise Visage, disposition untouched. Always present. Not
  stored.
- **Default.** The obscured name the placement builder already makes from per-component
  visibility (today's behavior). Present only when the token has a stored obscured name
  that differs from its real name and no stored guise produced it. Reveals to True form.
  This is how existing tokens and existing configs keep working with no setup.

### 3.3 Storage

Definitions live on the **actor**, so every token placed from it inherits them:

```js
actor.flags["pf1-token-randomizer"].guises = {
  list:  [ /* guise objects, §3.1 */ ],
  start: "default"   // "default" | "true" | <guise id>: applied at placement (§5.5)
}
```

For an unlinked token, the menu edits `tokenDoc.baseActor`, not the synthetic actor, so
a guise added mid-session reaches the token's siblings too. Per-token-only guises are a
non-goal (§12). The menu's custom-name box covers one-offs.

Token **state** lives on the token (all per-placement, see §9.1):

| Token flag | Meaning |
|---|---|
| `obscure`, `obscuredName` | Unchanged. What the gate reads |
| `guise` | Active guise id, `"default"`, `"custom"`, or absent (True form) |
| `lastHidden` | The last guise that hid the name. The reveal toggle returns to it |
| `nameDraws` | Rolled name parts (§4.1) |
| `defaultName` | The Default entry's name, kept once a guise overwrites `obscuredName` (§3.2) |
| `customName` | The last custom name, so the Custom entry can be returned to |
| `presentedDisplay` | The display mode players had before a guise hid the name (§5.3) |
| `revealedFrom` | Unchanged. Mode before a reveal raised it |

### 3.4 Why names don't go through Visage's name override

The presented name is written to `obscuredName`. The token's real name never changes.

1. **The GM keeps seeing the truth.** Nameplate, sheet, tracker and chat all show
   "Stoic Lycanthrope" to the GM. Visage's `changes.name` renames the token for
   everyone (`visage-composer.js`, "F. Name Override").
2. **Every surface is already covered.** All of them go through `shouldObscure`. A
   Visage rename would skip that check, and it would also change the name that
   duplicate-avoidance and astora's display-name helper compare against.
3. **Visage names are fixed strings.** One Visage can't be "Stoic Wolf" on one token
   and "Grim Wolf" on another.

So the guise owns name and disposition, and the Visage owns the look (§5.1).

## 4. Names

### 4.1 Storing the draws

At placement, `randomizeTokenName` also writes a snapshot of the resolved components:

```js
nameDraws: [
  { type: "adjective", obscure: "both", value: "Stoic" },
  { type: "actor",     obscure: "both" },               // value resolved at rebuild time
  { type: "database",  obscure: "dm",   value: "Grukk", obscuredText: "" }
]
```

This is a snapshot rather than indexes into the actor's segment list, so editing the
actor's name config after placement can't scramble an existing token's guise names.
`buildNames` already resolves every segment. It only needs to return the per-segment
values alongside the two strings.

### 4.2 Building a guise's name

For `name.mode: "custom"` with `name.rolled` on and a stored `actor` draw:

- The `actor` draw outputs `name.text`, whatever its own visibility.
- Every other draw contributes what it contributes to the obscured name today: `both`
  gives its value, `obscured` gives its value, `dm` gives its `obscuredText` or nothing.

So the rule for players is: "In a guise, the Actor Name component shows the guise's
name. Everything else follows its obscured-name visibility." That reuses the existing
semantics instead of adding a per-guise visibility grid.

| Name config | Real name | Guise text | Players see |
|---|---|---|---|
| [Adjective: both] [Actor Name: both] | Stoic Lycanthrope | Wolf | Stoic Wolf |
| [Roster given: real only] [Actor Name: both] | Grukk Bugbear | Hooded Figure | Hooded Figure |
| [Adjective: both] [Actor Name: real only, sub "creature"] | Grim Owlbear | Bear | Grim Bear |
| [Roster given + surname: both] (no Actor Name) | Aldric Thorne | Hooded Figure | Hooded Figure (literal, §4.3) |

### 4.3 When the rule can't apply

`name.text` is used as typed when any of these hold:

- `name.rolled` is off,
- the token has no `nameDraws` (placed before this shipped, linked, or name randomizer off),
- the draws contain no `actor` component (nothing to swap).

A text-swap fallback (replace the actor name inside the real name) was considered and
dropped: it misfires on roster names and partial matches.

### 4.4 Uniqueness

Duplicate avoidance keeps chasing the real name only. Two guised siblings can collide
("Stoic Wolf" twice) only when they differ solely in real-only components. Accepted and
not chased.

## 5. Applying a guise

One function, `applyGuise(tokenDoc, guiseId)`, GM only. In order:

1. **Compute** the presented name (§4), or none for True form and `name.mode: "real"`.
2. **One token update** with `obscure`, `obscuredName`, `guise`, `lastHidden`,
   `disposition` (if set), and any display-mode change from §5.3. One update means one
   `updateToken`, so `refreshObscuredSurfaces` runs once.
3. **Visage** (§5.1), after the update, because it needs the placed token object.

### 5.1 Visage

Public API only (`apply`, `remove`, `getAvailable`, `isActive`). It's identical in
4.6.3 (server) and 5.0.0 (v14 reference). astora's polymorph `token-look` calls
`VisageComposer.compose` directly. Guises don't copy that, because the internals are
what an update is most likely to break.

- **Switching guises:** `remove(token, previous.visage.id)` if it differs from the new
  one, then `apply(token, next.visage.id)`. The explicit remove matters when the old
  Visage is an overlay. An identity apply already swaps the old identity out.
- **True form** removes the guise's layer only. It never calls `revert`, which would
  also strip unrelated layers, e.g. a rage Visage applied by astora's buff-automation.
- **Mode:** applied in the Visage's own mode. The editor recommends identity Visages.
- **Picker:** `getAvailable` reads only `token?.actor`, so the editor can call
  `getAvailable({ actor })` with no token. This is fragile but true in both versions. It
  needs rechecking on any Visage update.
- **Warnings in the editor** (shown, not enforced):
  - The Visage sets `changes.disposition`. Visage treats a manual disposition change
    while a stack is active as an edit to the base (`handleTokenUpdate` ghost-edit) and
    re-composes, so the layer's disposition wins and the quick disposition buttons
    silently stop working.
  - The Visage sets `changes.name`. This renames the token for the GM too (§3.4).
  - The Visage has automation. Visage may apply or remove it on its own.
- **Visage missing or inactive:** name and disposition still apply. The menu marks the
  guise with a warning icon. Art without Visage is a non-goal (§12).

### 5.2 Disposition

A guise may set disposition on apply (the bugbear reveal sets hostile). The menu also
has four disposition buttons (§7.2) that work independently of guises. The wolf turns
hostile while still a wolf, and the guise doesn't change.

### 5.3 Nameplate

Today the presented name only reaches the canvas nameplate on hover, and only when the
display mode hides the name from players. A token with display mode *Hovered by
Anyone* shows players the **real** name on its nameplate while the chat shows the
obscured one. Guises have to close that gap, or the bugbear's nameplate gives it away.

| Transition | Display-mode change |
|---|---|
| Hiding the name, current mode grants players a name (HOVER / ALWAYS) | Store it in `presentedDisplay`, drop to the owner variant (HOVER → OWNER_HOVER, ALWAYS → OWNER) |
| Hiding the name, current mode already hides it | No change, no flag |
| Showing the name, `presentedDisplay` set, mode still the variant we set | Restore `presentedDisplay`, clear it |
| Showing the name, mode hides it from players | Today's reveal: raise to HOVER, record `revealedFrom` |
| Hiding again after that | Today's restore from `revealedFrom` |

The `refreshToken` hook then shows non-observers the presented name:

- always, when `presentedDisplay` is ALWAYS,
- on hover, when it is HOVER,
- on hover with the *Show Obscured Name on Hover* setting on, when there is no
  `presentedDisplay` (today's behavior).

The GM owns the token, so OWNER variants keep showing the GM the real name.

### 5.4 The quick reveal

Left-clicking the HUD button (§7.1):

- **Current entry hides the name** (a custom guise, Default, or a custom name): apply
  its `revealsTo`. Default and custom names reveal to True form.
- **Current entry shows the name** (True form, or a `name.mode: "real"` guise): apply
  `lastHidden`, if any.

The lycanthrope's "Wolf" guise reveals to "Lycanthrope (wolf form)". The bugbear's
"Hooded Figure" reveals to True form. One click does the right thing in both cases, and
a second click puts the disguise back.

### 5.5 Placement

After `randomizeTokenName`, the placement hook applies `guises.start`:

- `"default"` (the default value): today's behavior, unchanged.
- `"true"`: clear the obscure flags.
- a guise id: the name and disposition go in the same update as the rolled name. The
  Visage is applied on `drawToken`, the same way astora's buff-automation re-applies
  Visages to new tokens (`buff-toggle-automation.mjs:433-445`).

Linked tokens don't run the randomizer but still get `start` applied.

### 5.6 Several tokens

Buttons in the HUD menu act on every controlled token, like core's HUD toggles. Each
token resolves the guise by id against its own actor's list, and tokens whose actor
lacks that guise are skipped. Reveal and disposition apply to all of them. A whole
pack of werewolves is revealed in one click.

## 6. Settings

Guises are gated by the existing master setting `enable-obscured-npc-names`. With it
off, the HUD button is absent and placement ignores `start`. The setting's label
becomes "Enable Obscured Names & Guises". Its hint changes too, and that edit is logged
in README-EDITS when built. No new setting.

## 7. UI

### 7.1 HUD button

The button stays in the right column, where the mask button is now, with the same icon
(`fa-mask`). It's shown to the GM when any of these hold:

- the actor has guises,
- the token has an obscured name,
- the actor has no player owner.

The last condition is new: it keeps disposition and custom names one click away on any
NPC. PCs don't get the button.

- **Left click:** the quick reveal (§5.4).
- **Right click:** open the menu (§7.2).
- **Highlighted** while the name is hidden (as now).
- **Tooltip** (the cue): `Players see: Stoic Wolf` on the first line, `Left: reveal ·
  Right: guises` on the second.

### 7.2 Menu

The menu is a palette next to the right column, positioned like core's status-effects
palette and built inside `#token-hud` so delegated actions keep working
([[reference_token_hud_layout]]). All selectors are scoped to `#token-hud`.

```
┌ Guises ─────────────────────────┐
│ ● True form       Stoic Lycanthrope│
│ ○ Wolf            Stoic Wolf    │
│ ○ Wolf (revealed) Stoic Lycanthr…│  ⚠ if Visage missing
├─────────────────────────────────┤
│ [ Custom name…            ] [✓] │
├─────────────────────────────────┤
│ Disposition  [F] [N] [H] [S]    │
├─────────────────────────────────┤
│ [Edit guises…]                  │
└─────────────────────────────────┘
```

- Each row shows the guise label and what players would see on this token.
- **Custom name** applies a one-off guise (`guise: "custom"`, reveals to True form),
  without touching the actor.
- **Disposition buttons:** friendly, neutral, hostile, secret. The current one is
  highlighted.
- **Edit guises…** opens the editor (§7.3) for the base actor.

### 7.3 Guise editor

An AppV2 window per actor ([[feedback_appv2]]). It opens from the menu and from a
"Guises…" button on the Randomizer dialog's Name tab. Each guise is one compact row
with collapsible details:

- label,
- name: Real / Custom + text + "Keep rolled parts" checkbox,
- disposition: Leave / Friendly / Neutral / Hostile / Secret,
- Visage dropdown, with warnings from §5.1,
- reveals to.

A **Start as** dropdown sets `guises.start`. Each row has a **"Players see:"** preview,
using a sample roll of the actor's name config, like the Name tab's preview.

Hints are one line each ([[feedback_terse_hints]]). The full explanation goes in the
README.

### 7.4 Token config Identity tab

The existing obscure checkbox and name field stay. They're the raw flags, and the
custom name box covers the common case. Revisit after use.

## 8. Chat history and the chat cue

### 8.1 Decision

Old chat cards keep the name players saw when the card was posted. Patrick's preference
was weak and conditional on complexity, and it's cheap: one create hook, one read at
render, and an optional API argument. That's a change from today, where a reveal renames
old headers. It applies to every obscured name, not just guises.

### 8.2 Stamp

`preCreateChatMessage` (on the creating client, GM or player) stamps what non-observers
see for the speaker token and every token mentioned in the content
(`data-uuid`, `data-token-uuid`, the same selectors `refreshObscuredSurfaces` uses):

```js
message.updateSource({ "flags.pf1-token-randomizer.shownAs": [
  { uuid: "Scene.x.Token.y", name: "Stoic Wolf" },   // hidden at send time
  { uuid: "Scene.x.Token.z", name: null }            // real name was showing
]});
```

- **An array, not a map keyed by uuid.** Uuids contain dots, and dotted keys get
  expanded into nested objects ([[reference-chatdata-dotted-flags]]). `updateSource`
  runs after expansion, so the array survives.
- **Only presented names are stamped, never real names.** `null` means "the real name
  was showing", so the stamp leaks nothing a player didn't already see.
- Messages without a stamp (older ones) fall back to the current name, as today.

### 8.3 Reading it

New API `getMessageDisplayName(message, tokenDoc, user)`. For a user who would be
obscured from that token, it returns the stamped name, or the real name for a `null`
stamp. With no stamp entry it falls back to `getDisplayName`. The chat-header hook uses
it, and `refreshObscuredSurfaces` still re-renders, but stamped messages just render
the same.

**Consumers.** astora's `scripts/display-name.mjs` renders the chat name tags, so it
switches to the new call. That's one line, and it covers attack-card targets and most
body mentions. Other chat-body consumers (roll-requests, critical-effects) adopt it when
touched. Until then their mentions follow the current name. Live UIs (combat tracker,
party-tablets target list, lighting readout, token picker) should follow the current
name and don't change.

### 8.4 GM cue in chat

For the GM, a header whose speaker stamp holds a name gets a muted suffix:
`Stoic Lycanthrope (as Stoic Wolf)`. This is GM-only and takes no extra data.

## 9. Compatibility and hazards

### 9.1 Prototype contamination

**Assign as Prototype Token** copies every token flag onto the prototype
(DESIGN.md §1.5). `guise`, `lastHidden`, `nameDraws` and `presentedDisplay` are
per-placement, just like `randomized`, so they join its scrub list in both the
`updateActor` and `createToken` defenses. `obscure`/`obscuredName` stay exempt, for the
reason §1.5 gives.

### 9.2 Visage

- Visage's ghost-edit captures manual `displayName` changes into the base while a stack
  is active. Its composer never overrides `displayName`, so the §5.3 changes survive a
  recompose. Disposition is the one field at risk (§5.1).
- The Visage API takes a placed `Token`, so guises apply only to tokens on the viewed
  scene. The HUD is always on the viewed scene, and §5.5 waits for `drawToken`.
- Visage 5.0 (v14) keeps the same API and the same `getAvailable` body. Recheck §5.1 at
  the v14 switch ([[project-v14-migration]]).

### 9.3 HUD crowding

The button replaces one that exists, so the count doesn't change, but the right column
gets a palette. astora's hud-overflow should leave it in place. Check its sort keys when
built.

### 9.4 Observer permission

Unchanged. A player with Observer on the actor sees through every guise.

## 10. Build order

| Phase | Scope | Testable by |
|---|---|---|
| 1 | `nameDraws` at placement. Guise data and resolver. `applyGuise` / reveal engine with §5.3. API: `applyGuise`, `revealGuise`, `getGuises`, `getActiveGuise`, `presentedNameFor` | Console |
| 2 | HUD button (left/right click, tooltip cue), menu with guise list, custom name, disposition buttons, several tokens | In game |
| 3 | Guise editor, Name-tab button, `start` at placement | In game |
| 4 | Visage: picker, apply/remove on switch, warnings, missing-Visage marker, `drawToken` apply | In game with Visage |
| 5 | Chat stamp, `getMessageDisplayName`, GM cue, astora display-name adoption | In game |
| 6 | README, CHANGELOG, setting label/hint, README-EDITS entries | Review |

Phase 1 includes §5.3 because without it a guise doesn't reach the nameplate, which is
the most visible place a name shows up.

## 11. Decisions

### 11.1 Settled with Patrick (2026-12-02/03)

- Name: **Guise**.
- Names ride on the obscured-name layer, not Visage's name (§3.4).
- GM cue: HUD tooltip and chat header (§7.1, §8.4).
- Old chat cards keep the name players saw (§8), because it's cheap.
- Several guises per actor.

### 11.2 Assumptions taken without asking (correct these if wrong)

- Left click reveals, right click opens the menu (§7.1). The reverse is a one-line swap.
- Guises live on the base actor, with no per-token definitions (§3.3).
- The button shows on any NPC token, not just tokens with guises (§7.1).
- `name.rolled` defaults on.
- Freezing chat names applies to all obscured names, including reveals of the Default
  entry. That's a behavior change from today's retroactive rename.
- Disposition set by a guise is not restored when it's removed. Disposition only moves
  forward (neutral wolf → hostile wolf → hostile lycanthrope).

### 11.3 Still open

- Whether the Identity-tab fields (§7.4) stay or fold into a "Guises…" button.

## 12. Non-goals

- **Token art without Visage.** It would duplicate Visage's editor and fight its
  original-state bookkeeping.
- **Automatic switching** (e.g. turning hostile on the first attack). The GM switches.
- **Per-token guise definitions.** The custom name covers one-offs.
- **Disguise skill integration.** Nothing here rolls or opposes a check.
- **Scanning card bodies** beyond the uuid-tagged mentions in §8.2.

## 13. As built (2026-12-03)

### 13.1 Files

| File | Role |
|---|---|
| `src/scripts/names/obscure.mjs` | The gate (`shouldObscure` etc.), moved out of `main.mjs` so guise code can import it. Chat stamp (`buildStamp`, `stampEntry`, `getMessageDisplayName`) and `refreshObscuredSurfaces` |
| `src/scripts/guises/data.mjs` | Definitions, `entriesFor`, `activeEntryId`, the §4.2 rebuild (`nameFromDraws`, `guiseNameWith`) |
| `src/scripts/guises/engine.mjs` | `applyGuise`, `revealGuise`, `setDisposition`, §5.3 display transitions, Visage swap, `applyStartGuise` |
| `src/scripts/guises/hud.mjs` | Mask button and menu |
| `src/scripts/guises/editor.mjs`, `src/templates/guise-editor.hbs` | Editor window |
| `randomizers/workers.mjs` | `buildNames` returns `draws`; placement writes `nameDraws` and `defaultName` |
| `main.mjs` | `createToken` split: guise-flag heal, `randomizeOnPlacement`, then `applyStartGuise` for linked and unlinked tokens. Prototype scrub covers `PLACEMENT_FLAGS`. Chat header, `preCreateChatMessage` stamp, nameplate hook, API |
| astora-mod `scripts/display-name.mjs` | Name tags read `getMessageDisplayName` when given the message |

### 13.2 Deviations from the design

- **The menu is not a core palette.** Core's `#toggleActivePalette(true)` runs in
  `_onRender`, before `renderTokenHUD` adds module buttons, and dereferences
  `.control-icon[data-palette=…]` without a null check. A HUD re-render with a module
  palette active would throw. The menu keeps its own open state (`openFor`, cleared on
  `closeTokenHUD`) and re-opens after re-renders.
- **Core never re-renders the token HUD on token updates** (only on targeting,
  `token.mjs:3423`). The `updateToken` hook re-renders it on presentation flags,
  `disposition` and `displayName`; an `updateActor` hook does so when the guise list
  changes.
- **The stamp skips player-owned tokens.** PCs are never obscured, and stamping every
  PC mention on every card is bloat.
- **Hidden** (for the §5.3 transitions) means `obscure` set and `obscuredName`
  non-empty, matching the old toggle. A legacy all-*Both* token (obscured name equal to
  the real name) counts as hidden, so applying True form to it raises a hiding display
  mode to HOVER, as the old toggle did. Its active entry still reads as True form.
- **Start guise skip rule:** a token that already carries a `guise` flag (region
  teleport recreation) is not given its start guise again.
- **Nameplate hook** reads the `obscure` flag before any settings read: `refreshToken` is
  hot and `game.settings.get` is not free.

### 13.3 Verified

- Node, fake documents (`guise-test.mjs`, scratchpad, not kept): §4.2 name table, the
  lycanthrope chain (start → hostile → reveal to wolf form → re-hide → True form), a
  legacy Default token with OWNER_HOVER (Default kept after a guise; reveal raises to HOVER
  and re-hide restores), and a custom name on an ALWAYS token. All display-mode
  transitions matched §5.3.
- Node, stubbed globals: the full `main.mjs` import graph resolves.
- **Not verified:** anything in Foundry, Visage calls, the chat stamp, and the menu and
  editor layout. A headless-Chrome layout run was blocked in the build session.
