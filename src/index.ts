import { z } from "zod";
import { serveStdio, StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import { McpServer } from "@modelcontextprotocol/server";
import { decompiler } from "./tools/decompiler";
import { investigatorSetup, investigatorCarvedShellUnpack, swfCarvedShellUnpackProcedureSKILL, swfWrapperDetectorSKILL, CarvedShellUnpack } from "./tools/investigator";
import { generalizerSkill, ImplementedGeneralizerTools, makeGeneralCodeFile } from "./tools/generalizer";
import { join } from "node:path";
import { copyModTemplate } from "./tools/modding";

function createServer() {
  const server = new McpServer({
    name: "SWFM",
    version: "1.0.0"
  });

  server.registerResource( // This is the very first thing to be called when starting the SWFM workflow.
    "the_swfm_workflow_manual",
    "swfm://skills/general-workflow-skills/SKILL.md",
    {
      title: "The SWFM Manual",
      mimeType: "text/plain"
    },
    async uri => ({
      contents: [
        {
          uri: uri.href,
          text: await Bun.file(join(import.meta.dir, "..", "skills", "general-workflow-skills", "SKILL.md")).text()
        }
      ]
    })
  )

  let _gameTitle: string = "";
  let _outputDirectory: string = "";

  server.registerTool("reset_outputDirectory",
    {
      description: "Use This tool if you got back to a partially complete or done game directory, " + 
                  "as most of the tools won't work without specifying the output directory " +
                  "and game title again",
      inputSchema: z.object({
        outputDirectory: z.string(),
        gameTitle: z.string()
      })
    },
    ({ outputDirectory, gameTitle }) => {
      _outputDirectory = outputDirectory;
      _gameTitle = gameTitle;
      shell = new CarvedShellUnpack({ outputDirectory, gameTitle });
      return {
        content: [
          {
            type: "text",
            text: "done"
          }
        ]
      }
    }
  )

  // DECOMPILE
  server.registerTool("swf_decompiler",
    {
      description: "this is the tool responsible for decompiling a .swf file and exposing its code and assets.",
      inputSchema: z.object({
        swfPath: z.string().describe("this is the path to where the target .swf is. the path should end with the .swf"),
        outputDirectory: z.string().describe("this is the output directory where the game will be decompiled, and will be used by most of the other tools too.")
      }),
    },
    async ({ swfPath, outputDirectory }) => {
      let log = await decompiler(swfPath, outputDirectory);
      _outputDirectory = _outputDirectory;
      _gameTitle = swfPath.substring(swfPath.lastIndexOf("/")+1, swfPath.length);
      return {
        content: [
          {
            type: "text",
            text: log as string
          }
        ]
      }
    }
  );

  // INVESTIGATION
  function dispatchCarvedShell(shell: CarvedShellUnpack, name: string, args: any) {
    switch (name) {
      case "swf_carved_shell_probe":
        return shell.probe(args.swfPath);
      case "swf_carved_shell_unpack":
        return shell.unpack(args.swfPath, args.maxDepth);
      case "swf_carved_shell_verify":
        return shell.verify(args.outerSwfPath, args.innerSwfPath);
      case "swf_carved_shell_repack":
        return shell.repack(args.outerSwfPath, args.patchedInnerSwfPath, args.finalSwfPath, args.tagId);
      default:
        throw new Error(`unknown carved-shell tool: ${name}`);
    }
  }

  let shell = new CarvedShellUnpack({ gameTitle: _gameTitle, outputDirectory: _outputDirectory });

  for (const tool of investigatorCarvedShellUnpack({ gameTitle: _gameTitle, outputDirectory: _outputDirectory })) {
    server.registerTool(
      tool.name,
      { description: tool.description, inputSchema: tool.inputSchema },
      async (args) => {
        const run = await dispatchCarvedShell(shell, tool.name, args);
        return shell.toResult(run);
      }
    );
  }

  server.registerTool("investigate_setup",
    {
      description: "This is the first prompt to use when reaching the investigation step",
      inputSchema: z.object({
        outputDirectory: z.string().describe("this is the output directory where the game will be decompiled, and will be used by most of the other tools too."),
        gameTitle: z.string().describe("this is the title of the game, it should be the name of the .swf file without the .swf extension")
      })
    },
    async ({ outputDirectory, gameTitle }) => {
      let log = await investigatorSetup(outputDirectory, gameTitle);
      return {
        content: [
          {
            type: "text",
            text: `${log}`
          }
        ]
      }
    }
  );

  server.registerResource(
    "investigatee_wrapper_manual",
    "swfm://skills/investigate-wrapper-detector/SKILL.md",
    {
      title: "The SWF wrapper detection skill",
      mimeType: "text/plain"
    },
    async uri => ({
      contents: [
        {
          uri: uri.href,
          text: await swfWrapperDetectorSKILL()
        }
      ]
    })
  )
  
  server.registerResource(
    "investigate_carved_shell_manual",
    "swfm://skills/swf-carved-shell-unpack/SKILL.md",
    {
      title: "The SWF carved shell skill",
      mimeType: "text/plain"
    },
    async uri => ({
      contents: [
        {
          uri: uri.href,
          text: await swfCarvedShellUnpackProcedureSKILL()
        }
      ]
    })
  )

  //  GENERALIZING
  server.registerResource(
    "generalizer_manual",
    "swfm://skills/generalize-game-scripts/SKILL.md",
    {
      title: "The Skill of the generalization step",
      mimeType: "text/plain"
    },
    async uri => ({
      contents: [
        {
          uri: uri.href,
          text: await generalizerSkill()
        }
      ]
    })
  )

  server.registerTool("generalized_file_creator",
    {
      title: "A Tool that is a part of the generalization step of the SWF workflow.",
      description: "This tool should be used in the step of generalizing the ActionScript files. it will create a file called " +
                  "generalized_script.md inside the game directory in the output directory.",
      inputSchema: z.object({
        outputDirectory: z.string().describe("this is the output directory where the game will be decompiled, and will be used by most of the other tools too."),
        gameTitle: z.string().describe("this is the title of the game, it should be the name of the .swf file without the .swf extension")
      })
    },
    async ({ outputDirectory, gameTitle }) => {
      let log = await makeGeneralCodeFile(outputDirectory, gameTitle);
      return {
        content: [
          {
            type: "text",
            text: log as string
          }
        ]
      }
    }
  )

  server.registerTool("append_general_block",
    {
      title: "Append to the generalized_scripts.md",
      description: "The tool to be used corresponding to the token descipline of the generalizer skill,"+
                   "This tool appends a general block to the `generalized_scripts.md`.",
      inputSchema: z.object({
        scriptPath: z.string(),
        description: z.string(),
        PFO: z.string().describe("Per Frame Operational (0 or 1)"), 
        DFC: z.string().describe("Distance From Client (0, 1 or 2)"), 
        DFCR: z.string().describe("Distance From Client Report, should be a report block, every line starts with a TAB").optional()
      })
    },
    async ({ scriptPath, description, PFO, DFC, DFCR }) => {
      let generalizerTools = new ImplementedGeneralizerTools(_outputDirectory, _gameTitle);
      let log = await generalizerTools.append_general_block(scriptPath, description, PFO, DFC, DFCR);
      return {
        content: [
          {
            type: "text",
            text: log as string
          }
        ]
      }
    }
  );

  server.registerTool("get_general_block",
    {
      title: "A Tool to get a specific general block",
      description: "The tool used to get a specific general block from generalized_scripts.md",
      inputSchema: z.object({
        scriptPath: z.string()
      })
    },
    async ({ scriptPath }) => {
      let generalizerTools = new ImplementedGeneralizerTools(_outputDirectory, _gameTitle);
      let result = await generalizerTools.get_general_block(scriptPath);
      return {
        content: [
          {
            type: "text",
            text: result as string
          }
        ]
      }
    }
  );

  server.registerTool("get_general_block_property",
    {
      title: "A Tool to get a specific general block's property",
      description: "The tool used to get a specific property of a specific general block from generalized_scripts.md",
      inputSchema: z.object({
        scriptPath: z.string(),
        description: z.string().optional(),
        PFO: z.string().optional(),
        DFC: z.string().optional(),
        DFCR: z.string().optional()
      })
    },
    async ({ scriptPath, description, PFO, DFC, DFCR }) => {
      let generalizerTools = new ImplementedGeneralizerTools(_outputDirectory, _gameTitle);
      let result = await generalizerTools.get_general_block_property(scriptPath, {
        description: description !== undefined,
        PFO: PFO !== undefined,
        DFC: DFC !== undefined,
        DFCR: DFCR !== undefined
      });
      return {
        content: [
          {
            type: "text",
            text: result as string
          }
        ]
      }
    }
  );

  server.registerTool("remove_general_block",
    {
      title: "A tool to remove a specific block",
      description: "The tool used to remove a specific block from `generalized_scripts.md`",
      inputSchema: z.object({
        scriptPath: z.string().describe("the specific block path you want to remove.")
      })
    },
    async ({ scriptPath }) => {
      let generalizerTools = new ImplementedGeneralizerTools(_outputDirectory, _gameTitle);
      let log = await generalizerTools.remove_general_block(scriptPath);
      return {
        content: [
          {
            type: "text",
            text: log as string
          }
        ]
      }
    }
  )
  
  server.registerTool("path_exists",
    {
      description: "A tool to check whether a path exists inside the generalized_scripts.md",
      inputSchema: z.object({
        scriptPath: z.string().describe("the specific block's path to check the existence of.")
      })
    },
    async ({ scriptPath }) => {
      let generalizerTools = new ImplementedGeneralizerTools(_outputDirectory, _gameTitle);
      let result = await generalizerTools.pathExists(scriptPath);
      return {
        content: [
          {
            type: "text",
            text: result ? "path exists" : "path doesn't exist"
          }
        ]
      }
    }
  )

  // MODDING
  server.registerTool("modding_template",
    {
      description: "The tool to copy the mod template to the game directory",
      inputSchema: z.object({
        outputDirectory: z.string(),
        gameTitle: z.string()
      })
    },
    async ({ outputDirectory, gameTitle }) => {
      let log = await copyModTemplate(outputDirectory, gameTitle);
      return {
        content: [
          {
            type: "text",
            text: log as string
          }
        ]
      }
    }
  );
  
  // OPTIMIZATION
  // no tool so far.

  // User prompts
  server.registerPrompt(
    "basic_swfm_prompt",
    {
      title: "A Basic SWF Prompt",
      description: "Use this prompt to start the SWFM workflow on a specific .swf",
      argsSchema: z.object({ pathToSWF: z.string() })
    },
    async ({ pathToSWF }) => ({
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text: `Apply the SWFM workflow to ${pathToSWF} as specified in the SWF workflow manual resource, writing the output to the same directory as the file.`
          }
        }
      ]
    })
  )

  return server;
}

const handle = serveStdio(
  createServer,{
  onerror: (error) => console.log("MCP had an error : ", error)
});

console.log("MCP Server is running");
process.on("SIGINT", () => void handle.close());
