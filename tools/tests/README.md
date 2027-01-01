# Tests

Run from `tools/test-kit` in the workspace: `node run.mjs pf1-token-randomizer`

| File | Covers |
| --- | --- |
| `values.test.mjs` | ability scores, coins, encounter CR and treasure, name files |
| `skills.test.mjs` | dealing skill ranks, the old skill ids |
| `guises.test.mjs` | names built from parts, and a guise's name |

Placing tokens, guises on a token and what a player sees need a world: `quench-tests.mod.pf1-token-randomizer` in `tools/quench`.
