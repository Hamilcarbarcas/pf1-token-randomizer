# Release announcements

## [1.0.0] - 2026-07-17

## PF1 Token Randomizer V1.0.0
Randomizes ability scores, names, and carried treasure for unlinked NPC tokens as you drop them onto a scene. Configured per-actor from a Randomizer button on the sheet header, with world defaults for every new actor.

- Ability Scores — pick a generation method (standard/elite/champion arrays, 3d6, 4d6-drop-lowest, or your own), then fit the results to per-ability min/max constraints with optional priority weighting.
- Names — assembled from modular components: database names with weighted Race/Region/Gender filters, random adjectives, the actor's own name, or static text.
- Treasure — a gold-value formula (dice + @cr) converted into a pp/gp/sp/cp coin spread.
- Obscured NPC names (optional) — show players a decoy name for a token unless they have Observer permission, substituted in chat and the combat tracker.
- Only touches unlinked tokens — linked tokens are never modified, and re-randomization is suppressed on scene/region teleports.

https://github.com/Hamilcarbarcas/pf1-token-randomizer

Manifest URL: https://github.com/Hamilcarbarcas/pf1-token-randomizer/releases/latest/download/module.json
