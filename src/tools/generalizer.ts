import { $ } from "bun";
import { output } from "zod";


// gsf: generealized scripts file : where each file will be set alongside its general details and how it will function.
// gsd: generealized scripts directory: this directory is an exact copy of the real scripts directory, but will be passed
//      to the agent to generalize every script with its classes and functions
const generalizerPossibleOutputs = {
  "gsf_creation_error": "[generalizer]: couldn't create the generalized_scripts.md file " +
        "in the game directory inside the output directory, please make sure the permissions are " +
        "available, and that the directory being targeted is valid.",
  "gsf_created": "[generalizer]: the generalized_scripts.md have been created, proceed to the next step of the SWFM workflow.",
  "gsf_already_exist": "[generalizer]: the generalized_scripts.md file already exists within {}/{}." + 
        "proceed to the next step of the SWFM workflow.",
  "gsd_creation_failed": "[generalizer]: failed to create folder {} at {}/{}, please check the permissions.",
  "copy_scripts_failed": "[generalizer]: failed to copy the tree of {}/{}/scripts/* to {}/{}/generalized_scripts, please check the permissions",
  "generalizer_failed": "[generalizer]: generalizer failed. A fallback was done.",
  "fallback_failed": "[generalizer]: the fallback failed, probably due to permission related reasons, please manually delete {}/{}/{} if you can. Not doing so might break something in the future.",
  "fallback_succeeded": "[generalizer]: the fallback succeeded, now please repeat the operation."
}

function replaceAndLog(logTitle: string, replaceWith?: Array<string>) {
  let log: string = generalizerPossibleOutputs[logTitle as keyof typeof generalizerPossibleOutputs];
  if (replaceWith && replaceWith.length > 0) {
    replaceWith.forEach(element => {
      log.replace("{}", element)
    });
  }
  console.error(log);
}

export async function makeGeneralCodeFile(outputDirectory: string, gameTitle: string) : Promise<void> {
  if(!(await Bun.file(outputDirectory.concat(gameTitle).concat("generalized_scripts.md")).exists())) {
    const makeGeneralScriptsMD = $`touch ${outputDirectory}/${gameTitle}/generalized_scripts.md`.nothrow();
    if ((await makeGeneralScriptsMD).exitCode !== 0) {
      replaceAndLog("generalized_scripts_file_creation_error");
    }else {
      replaceAndLog("generalized_scripts_scripts_created");
    }
  } else {
    replaceAndLog("generalized_scripts_file_already_exist", [outputDirectory, gameTitle]);
  }
}

export async function codeFilesGeneralizer(outputDirectory: string, gameTitle: string) : Promise<void> {
  try{
    const makeGeneralFolder = await $`mkdir ${outputDirectory}/${gameTitle}/generalized_scripts`.nothrow();
    const copyAllScripts = await $`cp -r ${outputDirectory}/${gameTitle}/scripts/* ${outputDirectory}/${gameTitle}/generalized`.nothrow();

    if (makeGeneralFolder.exitCode !== 0) {
      replaceAndLog("gsd_creation_failed", ["generalized", outputDirectory, gameTitle]);
      throw "";
    }
    if (copyAllScripts.exitCode !== 0) {
      replaceAndLog("copy_scripts_failed", [outputDirectory, gameTitle, outputDirectory, gameTitle]);
      throw "";
    }
  } catch(error) {
    const fallback = await $`rm -rf ${outputDirectory}/${gameTitle}/generalized_scripts`.nothrow();
    replaceAndLog("generalizer_failed");
    if (fallback.exitCode !== 0) {
      replaceAndLog("fallback_failed", [outputDirectory, gameTitle, "generalized_scripts"]);
    } else {
      replaceAndLog("fallback_succeeded");
    }
  }
}
