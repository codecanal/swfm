import { z } from "zod";
import { serveStdio, StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import { McpServer } from "@modelcontextprotocol/server";
import { decompiler } from "./tools/decompiler";
import { investigatorSetup, investigatorCarvedShellUnpack, swfCarvedShellUnpackProcedureSKILL, swfWrapperDetectorSKILL } from "./tools/investigator";
import { makeGeneralCodeFile } from "./tools/generalizer";

function createServer() {
  const server = new McpServer({
    name: "SWFM",
    version: "1.0.0"
  });

  // DECOMPILE
  let _gameTitle: string = "";
  let _outputDirectory: string = "";
  server.registerTool("swf_decompiler",
    {
      description: "this is the tool responsible for decompiling a .swf file and exposing its code and assets.",
      inputSchema: z.object({
        swfPath: z.string().describe("this is the path to where the target .swf is. the path should end with the .swf"),
        outputDirectory: z.string().describe("this is the output directory where the game will be decompiled, and will be used by most of the other tools too.")
      }),
    },
    async ({ swfPath, outputDirectory }) => {
      await decompiler(swfPath, outputDirectory);
      _outputDirectory = _outputDirectory;
      _gameTitle = swfPath.substring(swfPath.lastIndexOf("/")+1, swfPath.length);
      return {
        content: [
          {
            type: "text",
            text: "decompiled"
          }
        ]
      }
    }
  );

  // INVESTIGATION
  for (const tool of investigatorCarvedShellUnpack({ gameTitle: _gameTitle, outputDirectory: _outputDirectory })) {
    server.registerTool(tool.name, { description: tool.description, inputSchema: tool.inputSchema }, tool.handler);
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
      await investigatorSetup(outputDirectory, gameTitle);
      return {
        content: [
          {
            type: "text",
            text: "decompiled"
          }
        ]
      }
    }
  );

  server.registerPrompt("investigate_wrapper", 
    {
      title: "The SWF wrapper detection skill",
      description: "This is the wrapper detection skill that will be used to detect the SWF wrapper of the target game. " + 
                   "it should be used in the investigation step of the SWFM workflow."
    },
    async ({}) => ({
      messages: [
        {
          role: "user" as const,
          content: {
            type: "text" as const,
            text: await swfWrapperDetectorSKILL()
          }
        }
      ]
    })
  );
  
  server.registerPrompt("investigate_carved_shell",
    {
      title: "The SWF carved shell skill",
      description: "This is the skill to be used to check and deal with the cases of incomplete game code where " +
                  "the full code is hidden inside a carved shell."
    },
    async ({}) => ({
      messages: [
        {
          role: "user" as const,
          content: {
            type: "text" as const,
            text: await swfCarvedShellUnpackProcedureSKILL()
          }
        }
      ]
    })
  );

  //  GENERALIZING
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
      makeGeneralCodeFile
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
  
  // MODDING
  server.registerPrompt("modding_target_game");
  server.registerTool("recompile_game");
  
  // OPTIMIZATION
  server.registerPrompt("optimize_target_game");
  return server;
}

const handle = serveStdio(
  createServer,{
  onerror: (error) => console.log("MCP had an error : ", error)
});

console.log("MCP Server is running");
process.on("SIGINT", () => void handle.close());
