/*
 * The decompiler tool is a module that is going to be specialized in checking the necessary
 * conditions are met before the 'FFDEC' decompiler is about to deal with the SWF file
 * and break it's ActionScript files in one side, and all the other assets on the other.
 *
 *  NOTE: this is a necessary tool module before the investigator tool will be called */

import { $ } from "bun";
import type { TupleType } from "typescript/unstable/sync";

// The possible logs the decompiler will return.
const decompilerPossibleLogs = {
  "swf_parse_error": "[decompiler]: unable to parse '{}', seems like the path given doesn't end with the .swf file.",
  "path_not_found": "[decompiler]: unable to find '{}', make sure the path to the .swf file is correct.",
  "output_directory_not_found": "[decompiler]: the output directory '{}' doesn't exist or is not a directory.",
  "ffdec_missing": "[decompiler]: the FFDec binary not found, please install it first.",
  "game_directory_creation_error": "[decompiler]: error making the game directory inside the desired output directory, please check the write permissions.",
  "exporting_scripts_error": "[decompiler]: error exporting the scripts of the .swf file, please check the file permissions, and the output folder permissions.",
  "exporting_assets_error": "[decompiler]: error exporting the assets of the .swf file, please check the file permissions and the output folder permissions.",
  "fallback_failed": "[decompiler]: one of the decompiler workflow commands failed, and the fall back command failed too, to remediate this please delete the folder called {} in the output directory specified, so repeating everything won't mess up the former directory.",
  "done": "[decompiler]: the decompiler job is done, reaching to the investigator now is necessary. DONE" // the only element in which we identify that a procedure is done, otherwise an issue happened, this is to simplify debugging in the agent.
};

let logsBasket: Array<String> = [];

// A shorthand to replace the logs with the necessary elements and to return them.
function replaceAndAddToBasket(logIndex: string, replaceWith?: string) : void {
  let modifiedString = decompilerPossibleLogs[logIndex as keyof typeof decompilerPossibleLogs];
  if (replaceWith && replaceWith.length > 0) {
    modifiedString = decompilerPossibleLogs[logIndex as keyof typeof decompilerPossibleLogs]?.replace("{}", replaceWith);
  }
  logsBasket.push(modifiedString);
}
function returnBasket(): String {
  let finalResult = ""
  logsBasket.forEach(element => {
    finalResult += element + "\n";
  });
  return finalResult;
}

function emptyBasket(): void {
  logsBasket = [];
}

export async function decompiler(swfPath: string, outputDirectory: string): Promise<String> {
  emptyBasket();
  if (swfPath.endsWith(".swf")) {
    if (await Bun.file(swfPath).exists()) {
      try {
        if ((await Bun.file(outputDirectory).stat()).isDirectory()) {
          await FFDECHandler(swfPath, outputDirectory);
        } else {
          replaceAndAddToBasket("output_directory_not_found", outputDirectory);
        }
      } catch (error) {
        replaceAndAddToBasket("output_directory_not_found", outputDirectory);
      }
    } else {
      replaceAndAddToBasket("path_not_found", swfPath);
    }
  } else {
    replaceAndAddToBasket("swf_parse_error", swfPath);
  }
  return returnBasket()
}

async function FFDECHandler(swfPath: string, outputDirectory: string) : Promise<String> {
  emptyBasket();
  const gameTitle = swfPath.substring(swfPath.lastIndexOf("/")+1, swfPath.length).replace(/\.swf$/i, "");
  try {
    if (outputDirectory.endsWith("/")) {
      outputDirectory = outputDirectory.substring(0, outputDirectory.length-1);
    }

    // Creating the game directory.
    const makeGameDirectory =  await $`mkdir -p ${outputDirectory}/${gameTitle}`.nothrow();

    // Verifying to make sure everything went alright for every command.
    if(makeGameDirectory.exitCode != 0) { replaceAndAddToBasket("game_directory_creation_error"); }

    // Decompiling the scripts and assets.
    const exportScripts = await $`ffdec -export script ${outputDirectory}/${gameTitle}/scripts ${swfPath}`.nothrow();
    const exportAssets = await $`ffdec -export image,sound,shape ${outputDirectory}/${gameTitle}/assets ${swfPath}`.nothrow();

    // Verifying to make sure exporting had no issues.
    if(exportScripts.exitCode != 0) { replaceAndAddToBasket("exporting_scripts_error"); }
    if(exportAssets.exitCode != 0) { replaceAndAddToBasket("exporting_assets_error"); }
  } catch(error) {
    const fallback = await $`rm -rf ${outputDirectory}/${gameTitle}`.nothrow();
    if(fallback.exitCode != 0) { replaceAndAddToBasket("fallback_failed"); }
  }
  replaceAndAddToBasket("done");
  return returnBasket();
}

