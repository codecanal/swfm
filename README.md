## SWFM

_A reverse-engineering MCP for SWF files._

SWFM is an MCP server built to make reverse engineering `.swf` files easier, around one very specific workflow. It plugs into an agent harness (opencode, Claude Code, Codex, ...) and exposes decompilation, investigation, generalization and modding tools, each backed by a skill under [`skills/`](skills/).

### What this is?

SWFM drives a decompile → investigate → generalize → mod/optimize pipeline over a Flash game. Everything it produces is written next to the target `.swf` in a chosen output directory, so a later session can resume from the tracker files (`checklist.md`, `generalized_scripts.md`, `game_analysis.md`) instead of re-reading the whole codebase.

### The SWFM workflow (must read)

The workflow SWFM strictly goes through is the following:

1. **Decompile** : the target `.swf` is decompiled first with `ffdec`, alongside an output directory where the extraction and all further operations will live.
2. **Investigate** : SWFM has skills for the cases where the decompiled output can't be worked with directly, and solves them. For example when the file's code is hidden in a carved array and only appears at runtime, or when the `.swf` you hold is not the real game but a thin wrapper around it.
3. **Generalize** " SWFM analyses the resulting scripts: how many script files there are, their line and token counts, and asks the user whether to scan specific files, use script-assisted generalization (a small module to be written by the model, e.g. in Python), or read the whole codebase.
   After the user chooses, the model walks the script files and, for each one, appends a block to a tracker called `generalized_scripts.md` in the same directory as the target `.swf`. Each block records properties such as whether the file has per-frame operations, the script's distance from the client, and a report on the ActionScript classes and structures that directly affect the player.
   The point of this step is to make modding and optimization cheap: returning to the directory in another model session won't re-consume tokens by repeating the whole SWFM workflow.
4. **Modding and optimization** (optional, user-driven) : SWFM reserves a default modding template at [`skills/modding-template/template.md`](skills/modding-template/template.md). The model stops after generalization until the user decides what modifications to apply. Then the user decides whether to just rebuild the modded `.swf`, or rebuild it and have the model test it. For pure optimization, scripts flagged as per-frame operational are usually the first targets.

> **NOTE:** every step of the SWFM workflow must maintain a checklist, so new sessions can smoothly pick up what is already present in the directory.

### Why this MCP was made

For both people and agents: to see what old Flash games had to offer, from code to game physics and strategy, so future generations can learn from them. And if you want to port a game to another engine or language, the tracker files this MCP produces (`checklist.md`, `generalized_scripts.md`, `game_analysis.md`) are very handy for porting with as few tokens as possible.

### Skills

The procedures live in [`skills/`](skills/), each a `SKILL.md` the agent can load. They are meant to be composed in order by the general workflow skill.

| Skill | What it covers |
| --- | --- |
| [`general-workflow-skills`](skills/general-workflow-skills/SKILL.md) | The master end-to-end procedure: acquire and decompile, investigate, generalize, then optionally optimize or mod. Enforces token discipline (read the codebase once) and session resumption through `checklist.md`. |
| [`swf-wrapper-detector`](skills/swf-wrapper-detector/SKILL.md) | Detects when a decompiled SWF is not the game but a thin shell/wrapper around it (arcadeprehacks-style loaders, preloader shells). Triages symptoms (starved script inventory, `loadBytes`/`URLRequest`, `ApplicationDomain.currentDomain` + `getDefinition`, parasite timers, site-lock class) and ends in one of three verdicts: URL-loader wrapper, embedded-loader wrapper, or not-a-wrapper. |
| [`swf-carved-shell-unpack`](skills/swf-carved-shell-unpack/SKILL.md) | Reverses carve-transformed `DefineBinaryData` shells (secureSWF-style preloaders). Documents the transform `R = S[n-K:] ++ S[K:]` and its invariant `R[0:K] == R[n-K:]`, how to detect it, and how to re-pack a patched inner SWF so the original shell still unlocks it. Ships with [`unpack-carved-swf.ts`](skills/swf-carved-shell-unpack/unpack-carved-swf.ts). |
| [`generalize-game-scripts`](skills/generalize-game-scripts/SKILL.md) | Builds the compact per-file catalog `generalized_scripts.md`. Defines the block format and the `PFO` (per-frame operational), `DFC` (distance from client, 0/1/2) and `DFCR` (distance from client report) properties, and the mandatory stop gate that measures cost, writes `game_analysis.md`, and offers the user three modes: goal-specific lazy pass, script-assisted hybrid, or full analysis. |
| [`modding-template`](skills/modding-template/template.md) | The default mod request template: fill in the placeholders (game title, output directory, menu position, trigger button, mod functions and their keys) and hand it back to the agent, which selects the scripts to modify from their `DFC`/`DFCR` catalog entries. |

### Evidence

This is a screenshot for the first 3 steps of the SWFM workflow, applied with the model _SubQ Savant 1.4_ in opencode, which did them all for just ~80K tokens, and then made a simple mod for 120K tokens more.

The target game was _Bob the Robber 2_; you can get it from Flashpoint Archive [here](https://flashpointarchive.org/view?id=fe964fe7-bec1-7e2c-3314-06919adfb66b).

![SWFM workflow, steps 1 to 3](media/imgs/screenshot-2026-12-13_22-27-04-ghostty.png)
![SWFM workflow, modding and optimization](media/imgs/screenshot-2026-12-13_22-27-09-ghostty.png)

Prompts used:

1. `Apply the SWFM workflow to /home/luigi/Projects/testing/bob_the_robber_2.swf as specified in the SWF workflow manual resource, writing the output to the same directory as the file.`
with the help of `/swfm:basic_swfm_prompt <swf_path>`
2. 
```
Using the default mod template, create the following mod menu :
- A trigger button to change the player's speed by 4 modes, which are x1 x2 x3 x5; the trigger button is G.
- A button to add +100 funds to the player.
- A trigger button that, when triggered, the items the player currently have won't disappear after use.
- A trigger button that when triggered, if a level has an elevator, it will speed up by x10.
```


And here's the final modded game:

[![Watch the mod test video](media/vids/bob_the_robber_mod_test-poster.jpg)](media/vids/bob_the_robber_mod_test.mp4)

_Click the preview to watch the video (`media/vids/bob_the_robber_mod_test.mp4`). GitHub doesn't play videos embedded in READMEs, so it opens from the link instead._

### Requirements

- [Bun](https://bun.com) runtime 1.4.4 or later.
- `ffdec` (JPEXS Free Flash Decompiler) available as a command on Linux, or in `PATH` on Windows.
- Optional: [Ruffle](https://ruffle.rs) if you want SWFM to run and test the resulting `.swf` itself.

### Getting started

Install dependencies:

```bash
bun install
```

Run the MCP server:

```bash
bun run index.ts
```

Type check:

```bash
bun check
```

Format the code with `bun fmt`.

### Project layout

```
src/
  index.ts          MCP server entry point; registers the tools
  tools/
    decompiler.ts   ffdec-driven decompilation
    investigator.ts wrapper detection + carved-shell probe/unpack/verify/repack
    generalizer.ts  generalized_scripts.md block tools
    modding.ts      modding template helpers
skills/             the procedures documented above
media/              screenshots and videos used by this README
```

---

This project was created using `bun init` in bun v1.4.4. [Bun](https://bun.com) is a fast all-in-one JavaScript runtime.
