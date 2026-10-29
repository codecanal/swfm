---
name: swf-carved-shell-unpack
description: >-
  Unpack Flash SWFs that hide their real game/code inside a carve-transformed
  embedded binary (ByteArrayAsset / secureSWF-style preloader shell).
  Use when an outer SWF decompiles to only a handful of preloader classes while
  one big DefineBinaryData tag holds most of the file size, or when a game runs
  fine in Flash Player but tools show almost no code. Detects and reverses the
  tail-to-front carve transform, extracts the inner SWF recursively, and can
  re-pack a patched inner SWF so the original outer shell still unlocks it at
  runtime.
---

# SWF carved-shell unpack

## Symptom triage

The target uses this technique when ALL of the following hold:

1. `ffdec -header` or FFDec shows a normal-looking SWF (e.g. preloader,
   splash), but `-export script` yields only ~10 classes (preloader + a
   `ByteArrayAsset` wrapper + maybe `mx.core` stubs).
2. One `DefineBinaryData` tag accounts for most of the file size and its
   content does NOT start with `FWS`/`CWS`/`ZWS`.
3. The main preloader class contains runtime code touching the ByteArray:
   `position = length - <K>`, `readBytes`, `position = 0`, `writeBytes`,
   followed by `loader.loadBytes(...)`.

## The technique, precisely

Let the stored blob in the DefineBinaryData tag be `S` of length `n`, with a
carve constant `K` (e.g. 999). The shell performs at runtime:

```
S.position = n - K; tail = S.readBytes();   // last K bytes
S.position = 0; tail written at front;      // overwrites first K bytes
R = S[n-K:] ++ S[K:]                        // what the Loader receives
```

Because `S[999:]` itself ends with the tail, the reconstructed stream `R`
satisfies the self-consistency invariant:

```
R[0:K] == R[n-K:]        # the true SWF header, parked at S's tail, appears twice
```

The shipped layout is therefore:

```
S = junk(K bytes) ++ R[K : n-K] ++ R[0 : K]
```

Only the first `K` bytes of `S` are dead weight; a loader (Flash or
`loadBytes`) needs the shell to run first, which is exactly what hides the
game from static tools.

K is a small runtime constant (watch the decompiled expression; here it was
`"9"*8 substr(0,3) → 999`). Do not hardcode layout from decompiled source;
derive K empirically (see Detection).

## Detection (verification-first)

Use `unpack-carved-swf.ts` (sits next to this skill). Its pipeline:

1. Parse the outer SWF; inflate CWS (zlib). (ZWS/LZMA containers: uncompress
   first with an external tool; the tool errors out loudly on those.)
2. Enumerate all `DefineBinaryData` (tag id 87) blobs, largest first.
3. For each blob, find the carve constant K by brute force:
   - for k in 1..min(len, 65536): build `R(k) = S[-k:] ++ S[k:]`
   - accept when `R` starts with `FWS`/`CWS`/`ZWS` AND the zlib stream from
     offset 8 decompresses without error AND `R[:k] === R[-k:]` (invariant).
   Also probe the plain rotation form `S[-k:] ++ S[:-k]` (some packers use
   head-preserving rotation instead of overwrite), and the no-carve direct
   embed (`S` itself is a full SWF).
4. Emit the inner SWF (bytes: reconstructed header + inflated body) plus a
   JSON manifest (offsets, K, hashes, nested results).
5. Recurse into extracted SWFs, nested shells are common; report depth.

A positive detection requires the zlib inflate to run to completion. Never
accept a candidate on the `CWS` signature alone.

## Patch / re-pack protocol (to keep the shell unlockable)

You patch the *inner* SWF (that's where all real code lives), then rebuild
the stored blob so the outer shell recomposes your patched stream:

1. Work on the reconstructed inner `R`. Apply patches, recompress.
2. Verify the invariant still holds: `R'[0:K] === R'[n-K:]`. Patches that
   touch the SWF header region or the last K bytes break shell recomposition
   (patched bytes in that window must be mirrored on both sides).
3. Rebuild `S'` for the DefineBinaryData tag (the `repack` subcommand does
   steps 2-5 automatically; pass `--tag-id N` to pick a specific blob's charId,
   otherwise it auto-selects the first blob that recomposes to an inner SWF):
   - `S'[0:K]`   = original junk head (dead weight; untouched garbage is fine)
   - `S'[K:...]` = `R'[K:]`
   - `S'[tail]`  = `R'[0:K]` (re-park the NEW head at the tail!)
   The rebuilt blob is K bytes longer than `R'`; that is expected, not an error.
   The DefineBinaryData payload must keep its 6-byte prologue (charId u16 +
   4 reserved bytes) verbatim, the shell's SymbolClass binds its ByteArrayAsset
   class to that character id; dropping or altering the prologue makes the
   player throw `Error #2136 (invalid data)` inside the preloader's init().
4. Replace the tag in the outer SWF (repack rewrites it in place and
   recompresses the container), then test in Ruffle: the shell must unlock
   the patched inner exactly as before. Confirm with the `verify` subcommand
   (it probes EVERY DefineBinaryData blob and reports per-blob, so use
   `--tag-id N` when the file carries more than one blob).
5. Sanity-check with the extractor manifest: re-running the unpacker on the
   rebuilt SWF must yield your patched inner byte-for-byte.

Common failure: patches in the tail window (SWF vectors/fontstables). If the
invariant fails, either mirror the patch on both regions or re-layout `S'`
as `junk(K) ++ R'[K:n-K] ++ R'[0:K]` explicitly.

## Evidence discipline

- Cite blob tag id, K, both hash checks (`R[:K] === R[-K:]` and inflate)
  before claiming the layout is proven.
- Never claim the runtime unlock "is the same" as your reconstruction: you
  observed shell source and reproducible decompression, not a Flash session.
- Keep all extracted/decompiled artifacts in a scratch dir. deliverables are the extracted/patched SWFs only.
