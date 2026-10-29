import { z } from "zod";
import { serveStdio, StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import { McpServer } from "@modelcontextprotocol/server";
import { decompiler } from "./tools/decompiler";
import { CarvedShellUnpack, investigatorCarvedShellUnpack } from "./tools/investigator";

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
  server.registerPrompt("investigator_skill");
  server.registerTool("investigate_wrapper");
  server.registerTool("investigate_carved_shell");

  //  GENERALIZING
  server.registerTool("generalize_game_script_files",
    {
      title: "A Tool that is a part of the generalization step of the SWF workflow.",
      description: "This tool should be used in the step of generalizing the ActionScript files. it will create a file " +
        "inside the game directory that simply creates a file called 'scripts_generalized.md' and will contain the tree " +
        "of the 'scripts' file of the game, so later for every script file path, beneath it will be an italic style text" +
        "describing what this script does, so early in the SWFM workflow, modding and optimizing will be much easier and costs less",
    },
    async () => {
      return {
        content: [
          {
            type: "text",
            text: ``
          }
        ]
      }
    }
  )
  server.registerTool("generalize_game_script_files_content");
  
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
