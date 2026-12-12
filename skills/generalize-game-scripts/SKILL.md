---
name: generalize-game-scripts
description: >-
  Build a compact per-file behavioral catalog of a decompiled game's scripts
  (generalized_scripts.md) so later modding/optimization never re-reads the
  codebase. Use right after the MCP decompiler tool produced
  <outputDirectory>/<gameTitle>/scripts, or whenever a session needs to know
  which script is Per-Frame Operational (PFO) or how far each script sits
  from the player (DFC 0/1/2) before touching it. STOPS MANDATORILY before
  generalizing: measures line/token cost, writes game_analysis.md, and asks
  the user to choose lazy / script-assisted / full mode.
---

# Generalize game scripts

## Purpose

This step reduces token consumption over the LONG run: every script file gets
one small catalog block describing what it does and how player-facing it is.
Later operations (modding, optimization, hooking) then read only the blocks and
the specific files they need, instead of re-scanning the whole codebase each
session.

## Preconditions

- The game is already decompiled by the MCP decompiler tool at
  `<outputDirectory>/<gameTitle>/` (with `scripts/` and `assets/` inside).
  `gameTitle` is the .swf file name WITH extension.
- If the catalog does not exist yet, call the `generalized_file_creator` tool
  with (`outputDirectory`, `gameTitle`). It creates the empty
  `<outputDirectory>/<gameTitle>/generalized_scripts.md`.
- The catalog path is canonical: never invent variants of the file name.

## MANDATORY stop gate — analysis report and mode choice

This skill's procedure is EXPENSIVE (one read per script across the whole
codebase). Before any generalization work begins, the agent MUST stop and do
ALL of the following. Skipping any of these steps is a bug:

1. **Measure the workload** — report the total line count of the currently
   decompiled game's scripts and the approximate token cost of reading them:

   ```
   find <outputDirectory>/<gameTitle>/scripts -name "*.as" -exec cat {} + | wc -l
   find <outputDirectory>/<gameTitle>/scripts -name "*.as" -exec cat {} + | wc -w
   ```

   Report the words-based estimate (words x ~1.3 tokens/word) AND the
   character-based estimate (total chars / ~4), because code is
   punctuation-dense and the char-based number is the realistic one.

2. **Produce a game-content analysis table** (before any generalization),
   covering at minimum: the wrapper/carved-shell verdict with its evidence,
   the engine(s) and libraries the game embeds, the game-code package tree
   with per-package class counts, the entry chain (preloader -> document
   class), asset counts (images/shapes/sounds), and the breakdown of line
   counts by component (levels vs game logic vs libraries).

3. **Store the table** in `<outputDirectory>/game_analysis.md` — the same
   directory that holds `checklist.md`. Do not leave the analysis only in
   the conversation; a fresh session must be able to read the file instead
   of recomputing it.

4. **Offer the user exactly three modes and wait for their answer** before
   continuing:

   - **Goal-specific lazy pass** — the user states the mod/goal first; only
     the packages and scripts on that call path are generalized. Cheapest.
   - **Script-assisted hybrid** — a static-analyzer script mechanically
     parses all files (structure, imports, event listeners, singleton
     usage); the agent deep-reads only the game-logic classes and ambiguous
     cases. Mid cost, near-full catalog quality.
   - **Full analysis** — every file read once, exactly per the working
     procedure below. Most faithful, most expensive.

   If the user picks lazy, the working procedure applies ONLY to the
   selected subset, and the catalog records that coverage is partial (note
   it in the first block of `generalized_scripts.md` via a header comment
   line written once by `generalized_file_creator`'s caller, or record the
   scope in `checklist.md`).

Only after the user has chosen may the working procedure below start.

## Block format (exact, deterministic)

One block per script file, in this exact layout:

```
<outputDirectory>/<gameTitle>/scripts/<Path/To/Script.as>
Description: <one or two lines on what this code file is responsible for>
PFO: <0 or 1>
DFC: <0, 1 or 2>
DFCR: <only present when DFC is 1 or 2>
  <short report: the variables, functions or classes of concern for
   optimizing or modding the game later>
```

Field meanings:

- **PFO** (Per Frame Operational): `1` when the script performs operations on
  every frame (ENTER_FRAME listeners, timer-driven loops, per-tick physics) —
  prime optimization targets later. `0` otherwise.
- **DFC** (Distance From Client): `0` — nothing player-related beyond
  presentation; the user has no impact through it. `1` — intermediary: between
  user interaction and outcomes (data validation, progress saving, event
  plumbing). `2` — directly gameplay-concerned for the player (currency
  calculation, fire rate, damage, inventory).
- **DFCR** (Distance From Client Report): exists ONLY when `DFC` is 1 or 2,
  otherwise it should be set empty. Keep it small — the handful of named symbols
  that future operations will touch. Empty DFCR for a DFC-1/2 file is a bug;
  DFCR on a DFC-0 file is also a bug. Also make sure the report content should be 
  padded with a single TAB, so pattern matching tools won't make mistakes.

## Working procedure (deterministic)

0. **Gate check:** the stop gate above (measurement, game_analysis.md, mode
   choice offered and answered) must already be satisfied. If not, stop and
   run it first. Record the chosen mode in `checklist.md`.

1. Enumerate the workload once:

   ```
   find <outputDirectory>/<gameTitle>/scripts -name "*.as" | sort
   ```

   Process the paths IN THAT ORDER; sort the list never-by-hand. The final
   block count MUST equal this count — verify at the end.

2. Read each script file ONCE, decide the fields, then immediately append
   its block via the tool (never accumulate a backlog of unappended files).

3. Cheap classes may be batch-judged with care: sound embeds (`*_snd.as`),
   plain asset wrappers (`*_mc.as` MovieClips with no code, or trivial
   constructors) get `Description`, `PFO: 0`, `DFC: 0` and NO DFCR — one tool
   call per file still. Do not skip files; every path from step 1 needs a
   block.

4. Verify coverage: the number of blocks in `generalized_scripts.md` equals
   the count from step 1; the paths match exactly.

## Tools to use (token discipline)

NEVER read `generalized_scripts.md` wholesale — not to check content, not to
update a block, not to verify coverage. Use the block tools exclusively:

- `append_general_block(scriptPath, description, PFO, DFC, DFCR)` — appends a
  block. `scriptPath` has the form `<outputDirectory>/<gameTitle>/scripts/*`.

- `get_general_block(scriptPath)` — returns only that file's block.

- `get_general_block_property(scriptPath, description?, PFO?, DFC?, DFCR?)` —
  returns only the requested properties of one block (each property argument
  is a boolean saying whether to include it).

- `remove_general_block(scriptPath)` — deletes a block (e.g. for a re-judge).

Shockingly bad pattern (forbidden): open the catalog, scroll it, regex the
whole file, or paste it into the conversation. Each of those burns tokens in
exact proportion to how well this skill is doing its job.

## Evidence discipline

- Descriptions state behavior ("handles weapon fire-rate and ammo consumption
  for the active gun"), not file names echo or guessed restatement.
- One- or two-symbol DFCRs beat vague prose: name the exact variables/
  functions/classes (e.g. `Player.fireRate`, `Game.currency`, `save()`).
- DFC is judged by what the code does, not by the file name. A file named
  `Sound.as` that mutes gameplay when the user cheats is DFC 1, not 0.
- If a file's role is genuinely ambiguous, still write the block — describe
  what IS known and mark the uncertainty in the DFCR rather than leaving the
  file uncovered.

## Reproducibility contract

Given ANY decompiled game, a fresh session executing the working procedure
must produce `generalized_scripts.md` covering every `.as` path found under
`<outputDirectory>/<gameTitle>/scripts` (same deck, same blocks, format as
above), verified by count equality in step 4 and never by reading the file
back. If the `generalized_file_creator` or block tools are unavailable, abort
and report — do not hand-maintain the catalog out-of-band.
