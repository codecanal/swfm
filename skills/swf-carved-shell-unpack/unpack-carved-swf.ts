#!/usr/bin/env bun
/**
 * unpack-carved-swf.ts
 *
 * Detects and reverses the "carved preloader shell" hiding technique used by
 * shell SWFs (secureSWF / ByteArrayAsset preloader packs):
 *
 *   The shipped outer .swf contains a DefineBinaryData blob `S` holding the
 *   REAL game SWF in carved form. The shell's preloader recomposes it at
 *   runtime before `Loader.loadBytes()`:
 *
 *       S.position = S.length - K;  tail = S.readBytes();
 *       S.position = 0;             S.writeBytes(tail);   // overwrites junk head
 *       R = S[len-K:] ++ S[K:]      // what the loader receives (must be valid SWF)
 *
 *   Because the parked tail equals the true SWF header, R[0:K] == R[len-K:].
 *
 * Also handles plain rotation shells (R = S[-K:] ++ S[:-K]) and direct
 * embedded SWFs, recursively (shells inside shells).
 *
 * Usage (bun):
 *   bun unpack-carved-swf.ts unpack  <outer.swf> [outdir] [--depth N]
 *   bun unpack-carved-swf.ts repack  <outer.swf> <patched-inner.swf> -o <final.swf> [--tag-id N]
 *   bun unpack-carved-swf.ts verify  <outer.swf> <inner.swf> [--tag-id N]
 *
 * Repack rebuilds the DefineBinaryData blob as:
 *   S' = originalJunkHead(K) ++ P[K:] ++ P[0:K]
 * so the shell recomposes exactly P (P = your patched inner SWF file).
 */

import { inflateSync, deflateSync } from "node:zlib";
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { createHash } from "node:crypto";

const SIGNATURES: Record<string, string> = {
  FWS: "uncompressed",
  CWS: "zlib",
  ZWS: "lzma",
};

type SwfDoc = { sig: string; version: number; declared: number; body: Buffer<ArrayBufferLike> };
type Tag = { code: number; headerLen: number; payload: Buffer };
type BlobRef = { charId: number; data: Buffer; prologue: Buffer; tagIndex: number };
type Probe = { form: "direct" | "overwrite" | "rotation" | "none"; k: number; inner: Buffer | null; notes: string[] };

// ---------------------------------------------------------------- swf parsing

function isSwfSig(b: Buffer, off = 0): boolean {
  if (off + 3 > b.length) return false;
  return b.subarray(off, off + 3).toString("latin1") in SIGNATURES;
}

function loadSwf(buf: Buffer): SwfDoc {
  if (buf.length < 8) throw new Error(`file too small (${buf.length} bytes)`);
  const sig = buf.subarray(0, 3).toString("latin1");
  if (!(sig in SIGNATURES)) throw new Error(`not a SWF (sig "${sig}")`);
  const version = buf[3] ?? 0;
  const declared = buf.readUInt32LE(4);
  let body: Buffer;
  if (sig === "FWS") {
    body = buf.subarray(8);
  } else if (sig === "CWS") {
    body = inflateSync(buf.subarray(8));
  } else {
    throw new Error("ZWS (lzma) containers are not supported here; pre-decompress with an external tool first");
  }
  return { sig, version, declared, body };
}

function loadSwfFile(path: string): SwfDoc {
  return loadSwf(readFileSync(path));
}

/**
 * Locate the tag-stream start WITHOUT trusting the RECT bit length: packed
 * shells (secureSWF et al) place odd padding after the header AND after the
 * End tag, so the naive `5-bit nbits` math can point into the void. Probe
 * candidate starts; the truth is the walk whose End tag lands closest to EOF
 * (minimal trailing padding).
 */
function findTagStart(b: Buffer): number {
  let best: { start: number; slack: number } | null = null;
  for (let s = 8; s <= 32; s++) {
    let pos = s;
    let seenEnd = false;
    let endPos = -1;
    while (pos <= b.length - 2) {
      const cl = b.readUInt16LE(pos);
      const code = cl >> 6;
      let len = cl & 63;
      let hl = 2;
      if (len === 63) {
        len = b.readUInt32LE(pos + 2);
        hl = 6;
      }
      if (pos + hl + len > b.length || code > 0x250) { pos = -1; break; }
      if (code === 0) { seenEnd = true; endPos = pos + hl + len; break; }
      pos += hl + len;
    }
    if (seenEnd) {
      const slack = b.length - endPos;
      if (slack >= 0 && slack <= b.length && (!best || slack < best.slack)) {
        best = { start: s, slack };
      }
    }
  }
  if (!best) throw new Error("could not locate tag-stream start (no candidate End tag at/before EOF)");
  return best.start;
}

/** Split the tag stream. Returns tags with headers merged into payload ranges. */
function parseTags(doc: SwfDoc): Tag[] {
  const b = doc.body;
  let pos = findTagStart(b);
  const tags: Tag[] = [];
  while (pos + 2 <= b.length) {
    const codeLow = b.readUInt16LE(pos);
    const code = codeLow >> 6;
    let len = codeLow & 0x3f;
    let headerLen = 2;
    if (len === 63) {
      len = b.readUInt32LE(pos + 2);
      headerLen = 6;
    }
    const payload = b.subarray(pos + headerLen, pos + headerLen + len);
    tags.push({ code, headerLen, payload });
    if (code === 0) break;
    pos += headerLen + len;
  }
  return tags;
}

function binaryDataBlobs(tags: Tag[]): BlobRef[] {
  const out: BlobRef[] = [];
  tags.forEach((t, i) => {
    if (t.code === 87 && t.payload.length >= 6) {
      out.push({
        charId: t.payload.readUInt16LE(0),
        data: t.payload.subarray(6),
        prologue: t.payload.subarray(0, 6),
        tagIndex: i,
      });
    }
  });
  return out.sort((a, b) => b.data.length - a.data.length);
}

// -------------------------------------------------------------------- probing

function sha256(b: Buffer): string {
  return createHash("sha256").update(b).digest("hex");
}

function tryInflateInner(r: Buffer): { ok: boolean; expanded?: Buffer; note: string } {
  if (r.length < 9 || !isSwfSig(r, 0)) return { ok: false, note: "no SWF sig" };
  const sig = r.subarray(0, 3).toString("latin1");
  if (sig === "FWS") return { ok: true, expanded: r, note: "uncompressed" };
  if (sig === "ZWS") return { ok: false, note: "ZWS inner requires external lzma" };
  try {
    const expanded = inflateSync(r.subarray(8));
    return { ok: true, expanded, note: "zlib ok" };
  } catch (e: any) {
    return { ok: false, note: `zlib fail: ${e.message}` };
  }
}

/** Try all candidate carve constants at once by scanning the blob's tail for SWF sigs. */
function probeBlob(blob: Buffer): Probe {
  const notes: string[] = [];
  const direct = tryInflateInner(blob);
  if (direct.ok) {
    notes.push(`direct embed: ${direct.note}`);
    return { form: "direct", k: 0, inner: blob, notes };
  }

  // Candidate k values: every tail-anchored position where the truth SWF sig
  // appears (R[0:3] == S[n-k : n-k+3] for both overwrite and rotation forms).
  const n = blob.length;
  const window = Math.min(n, 1 << 16);
  const cands = new Set<number>();
  for (let i = Math.max(0, n - window); i + 3 <= n; i++) {
    if (isSwfSig(blob, i)) cands.add(n - i);
  }
  if (cands.size === 0) return { form: "none", k: 0, inner: null, notes: ["no SWF sig near blob tail; not a carved shell"] };

  for (const k of [...cands].sort((a, b) => a - b)) {
    const rot = Buffer.concat([blob.subarray(n - k), blob.subarray(0, n - k)]);
    const ri = tryInflateInner(rot);
    if (ri.ok) {
      notes.push(`rotation form: K=${k} (${ri.note})`);
      return { form: "rotation", k, inner: rot, notes };
    }
    const over = Buffer.concat([blob.subarray(n - k), blob.subarray(k)]);
    const oi = tryInflateInner(over);
    if (oi.ok) {
      const invariant = over.subarray(0, k).equals(over.subarray(over.length - k));
      notes.push(`overwrite form: K=${k} (${oi.note}) invariant R[:K]==R[-K:]: ${invariant}`);
      return { form: "overwrite", k, inner: over, notes };
    }
  }
  return { form: "none", k: 0, inner: null, notes: ["sig candidates found but no candidate inflated: " + [...cands].slice(0, 5).join(",")] };
}

/** Rebuild the stored blob so the shell recomposes exactly `patchedInner`. */
function rebuildBlob(original: BlobRef, patchedInner: Buffer, probe: Probe): Buffer {
  if (probe.form === "direct") return patchedInner;
  if (probe.form !== "overwrite") {
    throw new Error(`repack only implemented for "overwrite" carve (got ${probe.form}); patch protocol in SKILL.md`);
  }
  const K = probe.k;
  const junkHead = original.data.subarray(0, K); // dead weight, overwritten at runtime
  return Buffer.concat([junkHead, patchedInner.subarray(K), patchedInner.subarray(0, K)]);
}

// ------------------------------------------------------------------- assembling

function emitTags(doc: SwfDoc, tags: Tag[], replacement?: { tagIndex: number; payload: Buffer }): Buffer[] {
  const b = doc.body;
  const parts: Buffer[] = [];
  const start = findTagStart(b);
  parts.push(b.subarray(0, start));
  tags.forEach((t, i) => {
    const use = replacement && i === replacement.tagIndex ? replacement.payload : t.payload;
    const len = use.length;
    const header =
      len < 0x3f
        ? Buffer.alloc(2)
        : Buffer.alloc(6);
    header.writeUInt16LE((t.code << 6) | Math.min(len, 0x3f), 0);
    if (len >= 0x3f) header.writeUInt32LE(len, 2);
    parts.push(header, use);
  });
  return parts;
}

function writeSwfCCompressed(body: Buffer, version: number, outPath: string): void {
  const declared = 8 + body.length; // FWS body length; body here excludes 8-byte header
  const comp = deflateSync(body, { level: 9 });
  const head = Buffer.alloc(8);
  head.write("CWS", 0, "latin1");
  head[3] = version;
  head.writeUInt32LE(declared + 0, 4);
  writeFileSync(outPath, Buffer.concat([head, comp]));
}

// ---------------------------------------------------------------------- commands

function cmdUnpack(input: string, outDirArg?: string, maxDepth = 4): void {
  const outDir = resolve(outDirArg ?? join(process.cwd(), basename(input, ".swf").replace(/\.?$/i, "") + "_unpacked"));
  mkdirSync(outDir, { recursive: true });
  const queue: { name: string; buf: Buffer; depth: number }[] = [{ name: basename(input), buf: readFileSync(input), depth: 0 }];
  const manifest: any = { input: resolve(input), items: [] };

  while (queue.length) {
    const { name, buf, depth } = queue.shift()!;
    const base = name.replace(/\.swf$/i, "");
    const doc = loadSwf(buf);
    const tags = parseTags(doc);
    const blobs = binaryDataBlobs(tags);
    const item: any = {
      swf: base,
      depth,
      sig: doc.sig,
      version: doc.version,
      declaredFileSize: doc.declared,
      actualInflated: buf.length, // crude; computed below for inner
      blobs: [],
    };
    for (const ref of blobs) {
      const probe = probeBlob(ref.data);
      const blobReport: any = {
        tagIndex: ref.tagIndex,
        charId: ref.charId,
        storedBytes: ref.data.length,
        probe: probe.form,
        k: probe.k,
        storedSha256: sha256(ref.data),
        notes: probe.notes,
      };
      if (probe.inner) {
        const sig = probe.inner.subarray(0, 3).toString("latin1");
        const verProbe = tryInflateInner(probe.inner);
        const innerName = `${base}@bin${ref.charId}${depth > 0 ? `@d${depth}` : ""}.swf`;
        writeFileSync(join(outDir, innerName), probe.inner);
        blobReport.inner = innerName;
        blobReport.innerSha256 = sha256(probe.inner);
        if (verProbe.expanded) {
          const expName = `${innerName.replace(/\.swf$/, "")}.expanded.swf`;
          writeFileSync(join(outDir, expName), Buffer.concat([Buffer.from("FWS", "latin1"), probe.inner.subarray(3, 8), verProbe.expanded.subarray(8)]));
          blobReport.expanded = expName;
        }
        if (depth + 1 < maxDepth) queue.push({ name: innerName, buf: probe.inner, depth: depth + 1 });
      }
      item.blobs.push(blobReport);
    }
    manifest.items.push(item);
  }
  writeFileSync(join(outDir, "manifest.json"), JSON.stringify(manifest, null, 2));
  console.log(`unpacked -> ${outDir}`);
  console.log(JSON.stringify(manifest.items, null, 2));
}

function cmdRepack(outerPath: string, patchedInnerPath: string, outPath: string, tagId?: number): void {
  const outer = loadSwfFile(outerPath);
  const patched = readFileSync(patchedInnerPath);
  const innerProbe = tryInflateInner(patched);
  if (!innerProbe.ok) throw new Error(`patched inner is not a loadable SWF: ${innerProbe.note}`);

  const tags = parseTags(outer);
  const blobs = binaryDataBlobs(tags);
  if (!blobs.length) throw new Error("no DefineBinaryData blobs in outer SWF");

  // Choose the blob to rebuild: explicit charId if asked; otherwise the first
  // blob (largest first) that recomposes to an inner SWF. Other blobs are left
  // untouched (they may be inert/other data).
  let ref: BlobRef | undefined;
  let probe: Probe | undefined;
  if (tagId != null) {
    ref = blobs.find((b) => b.charId === tagId);
    if (!ref) throw new Error(`no DefineBinaryData tag with charId ${tagId}`);
    probe = probeBlob(ref.data);
  } else {
    for (const b of blobs) {
      const p = probeBlob(b.data);
      if (p.inner) {
        ref = b;
        probe = p;
        break;
      }
    }
    if (!ref) throw new Error("no DefineBinaryData blob recomposes to an inner SWF; not a carved shell?");
  }
  if (!probe || !probe.inner) {
    throw new Error(`blob charId ${ref!.charId} does not recompose to an inner SWF; not a carved shell?`);
  }

  const newBlob = rebuildBlob(ref, patched, probe);
  // DefineBinaryData payload = prologue(charId u16 + 4 reserved bytes) + data.
  // The prologue must be preserved verbatim: the SymbolClass binds the shell's
  // ByteArrayAsset class to this character id.
  const rep = emitTags(outer, tags, { tagIndex: ref.tagIndex, payload: Buffer.concat([ref.prologue, newBlob]) });

  // verify by re-probing the REPLACED blob (in-memory, before writing);
  // never assume blobs[0], other blobs may be larger/inert.
  const verifyDoc: SwfDoc = { ...outer, body: Buffer.concat(rep) };
  const verifyTags = parseTags(verifyDoc);
  const verifyBlob = binaryDataBlobs(verifyTags).find((b) => b.tagIndex === ref!.tagIndex);
  if (!verifyBlob) throw new Error("verification lost the blob");
  const vp = probeBlob(verifyBlob.data);
  if (!vp.inner) throw new Error("verification failed to recompose inner SWF");
  // The loader honours the declared fileSize, so recomposition is compared
  // only over the patched stream's length (tail garbage is inert).
  const match = Buffer.compare(vp.inner.subarray(0, patched.length), patched) === 0;
  if (!match) throw new Error("repacked blob does not recompose to the patched inner byte-for-byte");

  writeSwfCCompressed(Buffer.concat(rep), outer.version, outPath);
  const repackDoc = loadSwfFile(outPath);
  const rt = parseTags(repackDoc);
  const rb = binaryDataBlobs(rt).find((b) => b.tagIndex === ref!.tagIndex);
  if (!rb) throw new Error("round-trip lost the blob");
  const rp = probeBlob(rb.data);
  const roundTripOk = !!rp.inner && Buffer.compare(rp.inner.subarray(0, patched.length), patched) === 0;
  console.log(`repack -> ${outPath}`);
  console.log(`  blob charId=${rb.charId} form=${probe.form} K=${probe.k} innerLen=${patched.length}`);
  console.log(`  shell round-trip recomposes patched inner exactly: ${roundTripOk}`);
  if (!roundTripOk) {
    console.error("  FIX: invariant broken; see SKILL.md patch protocol step 2");
    process.exitCode = 1;
  }
}

function cmdVerify(outerPath: string, innerPath: string, tagId?: number): void {
  const outer = loadSwfFile(outerPath);
  const inner = readFileSync(innerPath);
  const tags = parseTags(outer);
  const blobs = binaryDataBlobs(tags);
  if (!blobs.length) throw new Error("no DefineBinaryData blobs in outer SWF");
  const refs = tagId != null ? blobs.filter((b) => b.charId === tagId) : blobs;
  if (tagId != null && !refs.length) throw new Error(`no DefineBinaryData tag with charId ${tagId}`);

  let matched = false;
  for (const ref of refs) {
    const probe = probeBlob(ref.data);
    if (!probe.inner) {
      console.log(`blob charId=${ref.charId}: no recomposition (${probe.notes.join("; ")})`);
      continue;
    }
    const same = Buffer.compare(probe.inner.subarray(0, inner.length), inner) === 0;
    console.log(`blob charId=${ref.charId}: form=${probe.form} K=${probe.k} recomposed == provided inner: ${same}`);
    if (same) matched = true;
  }
  if (!matched && refs.length > 1) console.log("recomposed == provided inner: FALSE for every blob probed");
  process.exitCode = matched ? 0 : 1;
}

// ------------------------------------------------------------------------- main

// CLI surface is intentionally terse: this script is invoked as a subprocess by
// SWFM's registered MCP tools (src/tools/carved-shell.ts), not by humans, so
// argument problems print one concise line to stderr and exit(2).

const [cmd, ...rest] = process.argv.slice(2);

function argError(msg: string): never {
  console.error(`error: ${msg}`);
  process.exit(2);
}

try {
  if (cmd === "unpack") {
    const file = rest.shift();
    const out = rest.length > 0 && rest[0] !== undefined && !rest[0].startsWith("--") ? rest.shift() : undefined;
    const depthi = rest.indexOf("--depth");
    const depth = depthi >= 0 ? parseInt(rest[depthi + 1] ?? "4", 10) : 4;
    if (!file) argError("unpack needs <outer.swf> [outdir] [--depth N]");
    cmdUnpack(file, out, depth);
  } else if (cmd === "repack") {
    const outer = rest.shift();
    const inner = rest.shift();
    const oi = rest.indexOf("-o");
    const outArg = oi >= 0 ? rest[oi + 1] : undefined;
    const ti = rest.indexOf("--tag-id");
    const tagId = ti >= 0 ? parseInt(rest[ti + 1] ?? "", 10) : undefined;
    if (Number.isNaN(tagId ?? 0)) argError("--tag-id expects an integer charId");
    if (!outer || !inner || !outArg) argError("repack needs <outer.swf> <patched-inner.swf> -o <final.swf> [--tag-id N]");
    cmdRepack(outer, inner, outArg, tagId);
  } else if (cmd === "verify") {
    const outer = rest.shift();
    const inner = rest.shift();
    const ti = rest.indexOf("--tag-id");
    const tagId = ti >= 0 ? parseInt(rest[ti + 1] ?? "", 10) : undefined;
    if (Number.isNaN(tagId ?? 0)) argError("--tag-id expects an integer charId");
    if (!outer || !inner) argError("verify needs <outer.swf> <inner.swf> [--tag-id N]");
    cmdVerify(outer, inner, tagId);
  } else if (!cmd) {
    argError("missing command (unpack | repack | verify)");
  } else {
    argError(`unknown command "${cmd}"`);
  }
} catch (e) {
  // Terminal catch: subprocess consumers (MCP tools) read stderr, so failures
  // surface as ONE concise line instead of a full stack/source dump.
  console.error(`error: ${e instanceof Error ? e.message : String(e)}`);
  process.exit(1);
}
