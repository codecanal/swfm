---
name: swf-wrapper-detector
description: >-
  Detect whether a decompiled SWF is NOT the actual game but a thin shell/wrapper
  around it (arcadeprehacks / hackedarcadegames-style loaders, preloader shells).
  Use when the script export folder yields only a handful of generic UI classes
  (Button, ProgressBar, Theme, Main*), or when grep hits an external `.swf`
  URLRequest, `loadBytes`, a Loader-context with `ApplicationDomain.currentDomain`,
  or runtime `getDefinition` probes. Tells you where the real code lives and how
  to obtain it. Cross-check skills/swf-carved-shell-unpack/SKILL.md first when a
  DefineBinaryData blob may embed the game.
---

# SWF wrapper detector

## Purpose

A wrapper SWF is a tiny container that boots a SECOND file (embedded blob or a
URL) and then reaches into the loaded game at runtime to inject behaviour
(cheat timers, disclaimers, UI chrome). Everything you decompiled from the
wrapper is NOT the game; investing analysis effort on it is wasted work unless
you first locate the real file.

## Symptom triage

The target is a wrapper when MOST of the following hold:

1. **Starved script inventory.** The script export yields <= ~10 classes and
   total `.as` bytes are at least an order of magnitude smaller than a real game
   in the same series. Class names are UI-generic: `Main`/`MainC`, `Button`,
   `ButtonToggle`, `ProgressBar`, `Theme` — none of them game domain classes.
2. **Second-file loading.** The document class (SymbolClass bound to the SWF's
   document id, e.g. `MainC`) instantiates `Loader` and either
   - `load(new URLRequest(<url>), ctx)` — URL-loader wrapper, or
   - `loadBytes(<ByteArray>, ctx)` — embedded-loader wrapper.
   A URL ending in `.swf`, frequently with a cache-buster (`"?v=" +
   new Date().getTime()`), is conclusive for the URL-loader form.
3. **Same-domain loading for parasite access.**
   `new LoaderContext(false, ApplicationDomain.currentDomain)` — the wrapper
   forces the game into ITS OWN ApplicationDomain on purpose, so it can later
   resolve the game's internal classes via
   `ApplicationDomain.getDefinition("<GameClass>")`. This pairing
   (currentDomain context + getDefinition) is the strongest single signal.
4. **Parasite timers.** `Timer`/ENTER_FRAME handlers named like `hack`,
   `hack1..N`, `runPoll`, `runCommand` whose bodies are
   `getDefinition(...)`-then-mutate loops wrapped in empty `catch(error:Error)`
   blocks (they poll every tick until the class exists, so they must not throw).
5. **Wrapper chrome.** `Security.allowDomain("*")` (and
   `allowInsecureDomain("*")`), `stage.scaleMode/align` setup, a progress bar
   drawn by the wrapper, `syncFramerate()` copying the loaded game's frameRate,
   and credit strings ("hacked", "hackbar", "Hacked by ...").
6. **Site-lock helper.** An obfuscated final dynamic class with
   `§\xNN\xNN...§` names (real identifier names replaced by length-2/3
   "\u00A7"-surrounded strings). Typically it decodes an int table
   (XOR constant, e.g. `^ 0xCF6693`) into a list of whitelisted domains and
   compares against `new LocalConnection().domain`; on mismatch it sabotages
   the game (`stage.removeChildAt(0)`). In shipped mirrors this check is
   usually pre-defeated (its param becomes irrelevant). Presence of this class
   confirms the hacked-wrapper genre even when everything else is camouflaged.

Signals 2/3 together identify a wrapper with near certainty; 1/4/5/6 raise
confidence and tell you which genre.

## Detection procedure (verification-first, deterministic)

Decompilation is NOT done here. Invoke the MCP decompiler tool on the target
with the user-selected output directory; it creates
`<outputDirectory>/<swf filename>/scripts/` and `.../assets/`. Every step below
runs against those folders only.

1. **Script inventory.** From the tool's script export folder:

   ```
   find <outputDirectory>/<swf filename>/scripts -name "*.as" | wc -l
   wc -l <outputDirectory>/<swf filename>/scripts/**/*.as | sort -n
   ```

   Wrapper verdict if class count <= 10 AND the largest class is a
   Main/loader MovieClip whose name carries no game vocabulary.

2. **Token sweep** (case-insensitive) over the script export folder for:

   - `URLRequest` — grab the URL STRING, this is the pointer to the real game.
   - `new Loader|loadBytes|load(`
   - `ApplicationDomain.currentDomain` (expect BOTH a LoaderContext usage and a
     `getDefinition` usage)
   - `getDefinition(` — summarize the class-name arguments; these are the
     game's hook classes (game-specific, e.g. `Game`, `Menu`).
   - `Security.allowDomain`
   - `hack|runCommand|runPoll|TimerEvent.TIMER`
   - `hacked|hackbar` (credit strings)
   - `§\\x` (site-lock class, if present)

3. **Classify.** Before declaring a URL-loader wrapper, run the URL context
   check: the token sweep TRIES hits here on genuine games whose document class
   pulls in a publisher/platform API shim. Those are not wrappers.

   **URL context check** — inspect what the loaded content is USED for:
   - Wrapper: the loaded blob IS the game (progress bar tracks it, `stage`
     handed over to it, class internals poked via `getDefinition`).
   - Platform-API shim (false positive): the URL is a publisher domain
     (e.g. `agi.<publisher>.com/.../*.swf`), the loaded content is only
     added to the stage as a UI overlay or scores/ads API (e.g.
     `agi.init(key, gameId)`, `_abs.show({x,y})`), and the script inventory is
     huge. Verdict: not-a-wrapper.

   - **URL-loader wrapper:** `gameUrl = "<something>.swf[?query]"`. The wrapper
     downloads it relative to itself at runtime; you almost certainly need that
     second file from the same host/path (strip the `?query`). The SWF you hold
     contains ZERO game code — do not analyze the wrapper further except for
     understanding the injected hacks (see Parasite map below).
   - **Embedded loader wrapper:** loading source is a ByteArray. Hand off to
     skills/swf-carved-shell-unpack/SKILL.md (DefineBinaryData blob, carve
     transform, repack protocol).
   - **Neither loader nor getDefinition present:** NOT this pattern — the SWF
     is (or contains) the game; go read the game normally. (The SWF may still
     carry in-place mods — that is a different investigation pattern than a
     wrapper; wrapper detection is orthogonal to it.)

4. **Parasite map (the only wrapper analysis worth keeping).** For each
   `hackN`/command handler record: timer interval, target class from
   `getDefinition`, fields mutated (e.g. `units[i].status.hpCur`), and the
   trigger (keycode/button keycode list). This is the generalizable surface:
   the wrapper's edits to the real game are what you want, the wrapper's own
   UI code is noise.

## Evidence discipline

- Cite `file:line` in the decompiled archive for every claimed signal before
  declaring a wrapper; at minimum: the loaded-URL line, the LoaderContext line,
  and one getDefinition line.
- The URL string alone is NOT proof of the game's location-base (wrappers may
  build/obfuscate it). If the URL string is assembled dynamically (concat of
  `§...§` decode output etc.), decode it and confirm the target before
  reporting.
- Negative control: a genuine game of the same series exports hundreds of
  classes. Genuine games MAY still hit loader tokens in their document class
  (platform-API shims — see URL context check); report the classification from
  the check, not from raw token presence alone. If in doubt, compare against a
  known-real copy rather than eyeballing class counts.

## Reproducibility contract

Given ANY new target SWF, a fresh session executing steps 1-4 in order must
end with one of three terminal classifications (URL-loader wrapper /
embedded loader wrapper / not-a-wrapper), each backed by the cited evidence
lines (step 2 token-hit lines + counts from step 1). If both thresholds
(<= ~10 classes and a loader token hit) fail while script size still looks
starved, stop and ask before investing effort. Never re-read this skill's
worked example as a template for a different game's parasite map — only as a
proof that the procedure terminally classifies a wrapper.
