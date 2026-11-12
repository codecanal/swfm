---
name: general-workflow-skills
description: >-
  The end-to-end SWFM workflow for a target .swf file: copy it into the output
  directory, decompile it, investigate whether the decompiled content is the
  real game (wrapper / carved-shell detection), generalize the script codebase
  into the block catalog, and optionally optimize or mod it. Use when starting
  work on any .swf target, when resuming an existing output directory, or when
  unsure which phase of the SWFM pipeline applies next.
---

# SWFM general workflow

## Purpose

This is the master procedure for processing a `.swf` target. It chains the
specialized skills in the correct order and enforces the two invariants that
make SWFM viable on large legacy codebases:

1. **Token discipline** — read the whole codebase exactly once (during
   generalization); every later operation touches as few files as possible.
2. **Reproducibility** — a fresh session on an already-processed output
   directory must resume cleanly, never repeat completed phases.

## Phases

### Phase 1 — Acquire and decompile

1. Copy the target `.swf` file into `<outputDirectory>`.
2. Prompt the MCP decompiler tool to decompile it **in that same directory**,
   producing `<outputDirectory>/<gameTitle>/` (with `scripts/` and `assets/`
   inside). `gameTitle` is the `.swf` file name WITHOUT extension.
3. When finished, add "Phase 1. done" to the checklist you created.
### Phase 2 — Investigate

Set up the investigator and determine whether the decompiled content is the
actual game. Two cases, in order:

- **Wrapper** — the decompiled output is a thin shell around a second file.
  call the `investigate_wrapper` prompt to confirm and locate the real
  game.
- **Carved shell** — the real game is embedded in a carve-transformed
  `DefineBinaryData` blob. Follow `investigate_wrapper` tool and the tools it includes.

**Everything in this phase happens inside `<outputDirectory>`** — extraction,
overwrites, and any intermediate artifacts included. Never write outside it.

If the target is a wrapper or carved shell, the real game obtained here becomes
the decompiled codebase for all later phases.

When finished, add "Phase 2. done" to the checklist you create.

### Phase 3 — Generalize

1. Set up the generalization process with the `generalized_file_creator` tool.
2. Run the generalization procedure defined by calling `generalizer`, using its 
   block tools (`append_general_block`, `get_general_block`,
   `get_general_block_property`, `remove_general_block`) to control
   `generalized_scripts.md`.
3. When finished, add "Phase 3. done" to the checklist you create.
**Token discipline for the catalog:** never read `generalized_scripts.md`
wholesale. Query the blocks you need through the tools — do less, achieve
more. Reading the whole file is permitted exactly once per game, and only at
the end of the generalization phase for coverage verification (by count, not
by re-reading).

### Phase 4 — Modding and optimization (optional, user-driven)

These phases are **user-specific**: perform them only when the user asks.

#### 4.1 Optimization

Write a Python or Bash loop that parses the path tree of the original scripts
directory of the game and, for each RELATIVE script path, retrieves its properties **only if
its `PFO` is `1`**, then retrieves the remaining properties (`DFC`, `DFCR`).

> **WARNING — silence requirement.** The loop must run in total silence: no
> massive logs, no console output. Its only output, if any, goes to
> `optimization_search_log.md` in the same directory as
> `generalized_scripts.md`.

When finished, add "Phase 4.1. done" to the checklist you create.
#### 4.2 Modding

1. Use the `modding_template` tool to copy the default mod template into the
   same directory as `generalized_scripts.md`.
2. Tell the user to review the template and apply their preferred mod to the
   game.
3. Then use the generalizer block tools to determine which modules to start
   modifying, selecting the target set by each script's `DFC` and `DFCR`
   properties — only a specific, relevant subset of scripts is modified, never
   the whole tree.

4. When finished, add "Phase 4.2. done" to the checklist you create.
## Token discipline (mandatory)

Refuse, as far as possible, to read the whole game codebase for any operation:

- The **only** full-codebase read is the first generalization pass — and even
  that is per-file, one read per script, never a bulk dump.
- Every subsequent operation (optimization search, modding, hooking) works
  from the catalog blocks and touches only the specific files those blocks
  name.

This exists for two reasons:

1. **Reproducibility** — the user never repeats the same procedure on a game.
2. **Token economy** — the model consumes as few tokens as possible; the
   one-time generalization read is the unavoidable cost, and it buys
   permanently cheap access to every later operation.

## Session resumption (mandatory)

While executing any phase, mark every step done as it completes. 
Before starting work, create a file `<outputDirectory>/checklist.md` state, 
so a fresh session on an already-processed game resumes from the correct
phase instead of repeating completed procedures.