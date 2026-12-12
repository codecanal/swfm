import { $ } from "bun";
import { z } from "zod";
import { join, resolve } from "node:path";

export async function investigatorSetup(outputDirectory: string, gameTitle: string) : Promise<string | boolean> {
  try {
    (await Bun.file(outputDirectory.concat(`/${gameTitle}`)).stat()).isDirectory();
    (await Bun.file(outputDirectory.concat(`/${gameTitle}/scripts`)).stat()).isDirectory();
    (await Bun.file(outputDirectory.concat(`/${gameTitle}/assets`)).stat()).isDirectory();
  } catch(error) {
    console.error("[investigator]: please check that the game folder exists in the output directory, having the scripts and assets already present too.");
    return false;
  }

  return "[investiagtor]: you are now allowed to use the following skill files to proceed in the workflow of analysing the decompiled game.";
}

export async function swfWrapperDetectorSKILL() : Promise<string> {
  return await Bun.file(join(import.meta.dir, "..", "..", "skills", "swf-wrapper-detector", "SKILL.md")).text()
}

export async function swfCarvedShellUnpackProcedureSKILL() : Promise<string> {
  return await Bun.file(join(import.meta.dir, "..", "..", "skills", "swf-carved-shell-unpack", "SKILL.md")).text()
}


/*
 * Types shared by the carved-shell tool handlers. Every handler resolves to a
 * ToolResult so index.ts can register the methods without any glue logic:
 *
 *   for (const tool of investigatorCarvedShellUnpack({ outputDirectory })) {
 *     server.registerTool(tool.name, { description: tool.description, inputSchema: tool.inputSchema }, tool.handler);
 *   }
 *
 * The class performs NO .swf file/folder verification of any kind: the calling
 * tool assures the paths and the decompiler.ts owns everything .swf related,
 * this class only mediates the carved-shell skill script. The script is
 * spawned as a `bun` subprocess because its argv dispatch runs at import time,
 * so importing it directly would execute the CLI block.
 */
export type ShellRun = {
  tool: string;
  ok: boolean;
  exitCode: number;
  stdout: string;
  stderr: string;
}

export type CarveScratchRun = ShellRun & { manifest?: unknown };
export type ProbeShellRun = CarveScratchRun & { scratchDir: string };
export type UnpackShellRun = CarveScratchRun & { scratchDir: string };

export type ToolResult = {
  isError: boolean;
  content: { type: "text"; text: string }[];
}

export type CarvedShellToolRegistration = {
  name: string;
  description: string;
  inputSchema: z.ZodType;
  handler: (args: any) => Promise<ToolResult>;
}

export class CarvedShellUnpack {

  private readonly unpackerPath: string;
  private readonly scratchDir: string;

  constructor(parameters: {gameTitle: string, outputDirectory: string; unpackerPath?: string }) {
    this.unpackerPath = parameters.unpackerPath ?? resolve(import.meta.dir, "../../skills/swf-carved-shell-unpack/unpack-carved-swf.ts");
    this.scratchDir = join(parameters.outputDirectory, parameters.gameTitle, "/carvedshell");
  }

  // ------------------------------------------------------------- plumbing

  private async run(phase: string, args: (string | number)[]) : Promise<ShellRun> {
    const full = args.map(String);
    const proc = await $`bun ${this.unpackerPath} ${full}`.quiet().nothrow();
    const exitCode = proc.exitCode ?? 1;
    return { tool: phase, ok: exitCode === 0, exitCode, stdout: String(proc.stdout), stderr: String(proc.stderr) };
  }

  private async readManifest() : Promise<unknown> {
    if (await Bun.file(join(this.scratchDir, "manifest.json")).exists()) {
      return await Bun.file(join(this.scratchDir, "manifest.json")).json();
    }
    return undefined;
  }

  toResult(run: ShellRun | ProbeShellRun | UnpackShellRun) : ToolResult {
    return {
      isError: !run.ok,
      content: [{ type: "text", text: JSON.stringify(run, null, 2) }]
    };
  }

  // ---------------------------------------------------------- tool methods

  /**
   * Detection-only pass (script depth 0): no recursion, artifacts go to the
   * assured scratchDir. Returns the manifest items: blob charIds, probe form
   * (direct|overwrite|rotation|none), the carve constant K derived
   * empirically, sha256 evidence and the invariant check R[:K]==R[-K:].
   */
  async probe(swfPath: string) : Promise<ProbeShellRun> {
    const run = await this.run("probe", ["unpack", swfPath, this.scratchDir, "--depth", "0"]);
    return { ...run, scratchDir: this.scratchDir, manifest: await this.readManifest() };
  }

  /**
   * Full recursive unpack (shells inside shells): writes the reconstructed
   * inner SWF(s), a decompressed (expanded) variant for each, and
   * manifest.json into the assured scratchDir.
   */
  async unpack(swfPath: string, maxDepth?: number) : Promise<UnpackShellRun> {
    const depth = Math.min(8, Math.max(0, maxDepth ?? 4));
    const run = await this.run("unpack", ["unpack", swfPath, this.scratchDir, "--depth", depth]);
    return { ...run, scratchDir: this.scratchDir, manifest: await this.readManifest() };
  }

  /**
   * Evidence gate for the patch/repack loop: verifies that the outer shell
   * recomposes EXACTLY the given inner SWF byte-for-byte (invariant plus the
   * zlib inflate; never the signature alone).
   */
  async verify(outerSwfPath: string, innerSwfPath: string) : Promise<ShellRun> {
    return await this.run("verify", ["verify", outerSwfPath, innerSwfPath]);
  }

  /**
   * Re-embeds a PATCHED inner SWF into the outer loader so the shell still
   * recomposes the patched game at runtime: rebuilds the DefineBinaryData blob
   * as junkHead(K) ++ patchedInner[K:] ++ patchedInner[0:K] (the NEW head is
   * re-parked at the tail) while keeping the 6-byte tag prologue verbatim,
   * and verifies the round trip in memory and on the written file.
   */
  async repack(outerSwfPath: string, patchedInnerSwfPath: string, finalSwfPath: string, tagId?: number) : Promise<ShellRun> {
    const args: (string | number)[] = ["repack", outerSwfPath, patchedInnerSwfPath, "-o", finalSwfPath];
    if (tagId != null) {
      args.push("--tag-id", tagId);
    }
    return await this.run("repack", args);
  }

  // -------------------------------------------------- registration bridge

  getToolRegistrations() : CarvedShellToolRegistration[] {
    return [
      {
        name: "swf_carved_shell_probe",
        description:
          "Non-destructive carved-shell detection on the outer .swf. Returns per-blob: charId, probe form " +
          "(direct|overwrite|rotation|none), the empirically derived carve constant K, sha256 evidence, and the " +
          "invariant check R[:K]==R[-K:]. 'none' means no carved shell was found; any other form means the real game " +
          "SWF is parked inside a DefineBinaryData blob and the shell recomposes it only at runtime.",
        inputSchema: z.object({
          swfPath: z.string().describe("path to the outer .swf to check")
        }),
        handler: async (args: { swfPath: string }) => {
          return this.toResult(await this.probe(args.swfPath));
        }
      },
      {
        name: "swf_carved_shell_unpack",
        description:
          "Reverses the carve statically: writes the reconstructed inner SWF(s), a decompressed (expanded) variant " +
          "for each, and manifest.json into the carvedshell scratch dir. Handles direct embeds, overwrite-carve and " +
          "rotation-carve layouts, and recurses into nested shells. Reports every written file by name.",
        inputSchema: z.object({
          swfPath: z.string().describe("path to the outer .swf to unpack"),
          maxDepth: z.number().int().min(0).max(8).optional().describe("recursion for shells inside shells (default 4)")
        }),
        handler: async (args: { swfPath: string; maxDepth?: number }) => {
          return this.toResult(await this.unpack(args.swfPath, args.maxDepth));
        }
      },
      {
        name: "swf_carved_shell_verify",
        description:
          "Verifies that the outer shell recomposes EXACTLY the given inner .swf byte-for-byte (invariant check " +
          "R[:K]==R[-K:] plus a completed zlib inflate). Exit/stdout reports form and K.",
        inputSchema: z.object({
          outerSwfPath: z.string().describe("path to the outer .swf"),
          innerSwfPath: z.string().describe("path to the inner .swf to compare against the recomposition")
        }),
        handler: async (args: { outerSwfPath: string; innerSwfPath: string }) => {
          return this.toResult(await this.verify(args.outerSwfPath, args.innerSwfPath));
        }
      },
      {
        name: "swf_carved_shell_repack",
        description:
          "Re-embeds a patched inner .swf into the outer loader: rebuilds the DefineBinaryData blob as junkHead(K) ++ " +
          "patchedInner[K:] ++ patchedInner[0:K], keeps the 6-byte tag prologue verbatim, and verifies the round trip " +
          "in memory and on the written file. Requires the 'overwrite' carve form. Constraint: patches may not touch the " +
          "first/last K bytes unless mirrored on both sides.",
        inputSchema: z.object({
          outerSwfPath: z.string().describe("path to the original outer .swf"),
          patchedInnerSwfPath: z.string().describe("path to the patched inner .swf"),
          finalSwfPath: z.string().describe("where the rebuilt .swf is written"),
          tagId: z.number().int().optional().describe("DefineBinaryData charId to rebuild; default: largest blob")
        }),
        handler: async (args: { outerSwfPath: string; patchedInnerSwfPath: string; finalSwfPath: string; tagId?: number }) => {
          return this.toResult(await this.repack(args.outerSwfPath, args.patchedInnerSwfPath, args.finalSwfPath, args.tagId));
        }
      }
    ];
  }
}

/**
 * The intermediary index.ts consumes to register the carved-shell tools.
 * outputDirectory is the same variable the decompiler flow delivers; all
 * carved-shell artifacts land under <outputDirectory>/gametitle/carvedshell.
 */
export function investigatorCarvedShellUnpack(parameters: { gameTitle: string, outputDirectory: string; unpackerPath?: string }) : CarvedShellToolRegistration[] {
  return new CarvedShellUnpack(parameters).getToolRegistrations();
}
