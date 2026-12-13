import { $ } from "bun";
import { match } from "node:assert";
import { appendFile } from "node:fs/promises";
import { join } from "node:path";


// gsf: Generealized Scripts File, A markdown file containing the game scripts longside general info for them.
const generalizerPossibleOutputs = {
  "gsf_creation_error": "[generalizer]: couldn't create the generalized_scripts.md file " +
        "in the game directory inside the output directory, please make sure the permissions are " +
        "available, and that the directory being targeted is valid.",
  "gsf_created": "[generalizer]: the generalized_scripts.md have been created, proceed to the next step of the SWFM workflow.",
  "gsf_already_exist": "[generalizer]: the generalized_scripts.md file already exists within {}/{}." + 
        "proceed to the next step of the SWFM workflow.",
  "fallback_failed": "[generalizer]: the fallback failed, probably due to permission related reasons, please manually delete {}/{}/{} if you can. Not doing so might break something in the future.",
  "fallback_succeeded": "[generalizer]: the fallback succeeded, now please repeat the operation."
}

const generalizerToolsPossibleOutputs = {
  "gsf_not_found": "[generalizer->append]: the '{}/{}/generalized_scripts.md' was not found",
  "gsf_append_successful": "[generalizer->append]: block appended successfully to the generalized_scripts.md",
  "gsf_append_duplicate": "[generalizer->append]: whether a block with the same path already exists, can't add a duplicate.",
  "make_tmp_gsf_failed": "[generalizer->append]: failed to create a temporary file for specific block removal, please check the file creation permissions inside {}/{}",
  "removal_done": "[generalizer->append]: the targeted block was removed successfully"
}

let logsBasket: Array<String> = [];

// The usually used replace and log function from other modules.
function replaceAndAddToBasket(container: typeof generalizerPossibleOutputs | typeof generalizerToolsPossibleOutputs , logTitle: string, replaceWith?: Array<string>) : void {
  let log: string = container[logTitle as keyof typeof container];
  if (replaceWith && replaceWith.length > 0) {
    replaceWith.forEach(element => {
      log = log.replace("{}", element)
    });
  }
  logsBasket.push(log);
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

export async function generalizerSkill() : Promise<string> {
  let generalizerFile = Bun.file(join(import.meta.dir, "..", "..", "skills", "generalize-game-scripts", "SKILL.md"));
  if (await generalizerFile.exists()) {
    return await generalizerFile.text();
  } else {
    return "error: check that `skills/generalize-game-scripts/SKILL.md` exists."
  }
}

// A safe and verbose way to create the generalized_scripts.md file.
export async function makeGeneralCodeFile(outputDirectory: string, gameTitle: string) : Promise<String> {
  emptyBasket();
  if(!(await Bun.file(outputDirectory + "/" + gameTitle + "/" + "generalized_scripts.md").exists())) {
    const makeGameDirectory = await $`mkdir -p ${outputDirectory}/${gameTitle}`.nothrow();
    const makeGeneralScriptsMD = $`touch ${outputDirectory}/${gameTitle}/generalized_scripts.md`.nothrow();
    if ((await makeGeneralScriptsMD).exitCode !== 0 || makeGameDirectory.exitCode !== 0) {
      replaceAndAddToBasket(generalizerPossibleOutputs, "gsf_creation_error");
    }else {
      replaceAndAddToBasket(generalizerPossibleOutputs, "gsf_created");
    }
  } else {
    replaceAndAddToBasket(generalizerPossibleOutputs, "gsf_already_exist", [outputDirectory, gameTitle]);
  }
  return returnBasket()
}

// The tool related to the Tokens descipline of the `generalize-game-scripts/SKILL.md`
interface GeneralizedScriptsTools {
  // Appending to the `generalized_scripts.md`.
  append_general_block(scriptPath: string, description: string, PFO: string, DFC: string, DFCR?: string) : Promise<String>;
  
  // Getting a specific general block by scriptPath.
  get_general_block(scriptPath: string) : Promise<String>;

  // Getting a specific property of a specific general block by scriptPath
  get_general_block_property(
    scriptPath: string,
    { description, PFO, DFC, DFCR }: { description?: boolean; PFO?: boolean; DFC?: boolean; DFCR?: boolean },
  ): Promise<String>;
  
  // Removing a specific general block
  remove_general_block(scriptPath: string, outputDirectory: string, gameTitle: string) : Promise<String>;

  // A method to check whether or not a path exists, it is mainly used to prevent duplicates when adding
  // general blocks to the file.
  pathExists(scriptPath: string) : Promise<boolean>;
}

export class ImplementedGeneralizerTools implements GeneralizedScriptsTools {
  constructor(private outputDirectory: string, private gameTitle: string){
    this.outputDirectory = outputDirectory;
    this.gameTitle = gameTitle;
  }

  async pathExists(scriptPath: string): Promise<boolean> {
    emptyBasket();
    const generalizedScriptsFile = Bun.file(this.outputDirectory + "/" + this.gameTitle + "/" + "generalized_scripts.md");
    if (!(await generalizedScriptsFile.exists())) {
      replaceAndAddToBasket(generalizerToolsPossibleOutputs, "gsf_not_found");
    } else {
      // When the generalized_scripts.md is first created it is usually empty, therefore using `await` to retrieve
      // its content will throw an exception.
      try {
        const content = await generalizedScriptsFile.text();
        for (const line of content.split(/\r?\n/)) {
          if (line.trim() == scriptPath) {
            return true;
          }
        }
      } catch (e: any) {
        if (e.errno == -2) {
          return false;
        }
      }
    }
    return false;
  }

  public async append_general_block(scriptPath: string, description: string, PFO: string, DFC: string, DFCR?: string): Promise<String> {
    emptyBasket();
    if (DFCR == undefined) { DFCR = ""; }
    const generalizedScriptsFile = Bun.file(this.outputDirectory + "/" + this.gameTitle + "/" + "generalized_scripts.md");
    if (!(await generalizedScriptsFile.exists())) {
      replaceAndAddToBasket(generalizerToolsPossibleOutputs, "gsf_not_found");
      return returnBasket();
    } if (await this.pathExists(scriptPath) == true){
      replaceAndAddToBasket(generalizerToolsPossibleOutputs, "gsf_append_duplicate")
    }  else {
      await appendFile(this.outputDirectory + "/" + this.gameTitle + "/" + "generalized_scripts.md",
        `${scriptPath}\n` +
        `Description: ${description}\n` +
        `PFO: ${PFO}\n` +
        `DFC: ${DFC}\n` +
        `DFCR:\n` +
        `${DFCR ? "\t" + DFCR + "\n" : ""}` +
        `---\n`,
        "utf8"
      );
      replaceAndAddToBasket(generalizerToolsPossibleOutputs, "gsf_append_successful");
    }
    return returnBasket()
  }

  public async get_general_block(scriptPath: string): Promise<String> {
    emptyBasket();
    const generalizedScriptsFile = Bun.file(this.outputDirectory + "/" + this.gameTitle + "/" + "generalized_scripts.md");
    let result: string = "";
    if (!(await generalizedScriptsFile.exists())) {
      replaceAndAddToBasket(generalizerToolsPossibleOutputs, "gsf_not_found");
      return returnBasket();
    } else {
      const content = await generalizedScriptsFile.text();
      let found: boolean = false;
      for (const line of content.split(/\r?\n/)) {
        if (!found) {
          if (line.trim() == scriptPath) {
            found = true;
            result += line.trim() + "\n";
          }
        } else if (line.trim() != "---") {
          result += line + "\n";
        } else {
          break;
        }
      }
    }
    return result;
  }

  public async get_general_block_property(scriptPath: string, { description, PFO, DFC, DFCR }: { description?: boolean; PFO?: boolean; DFC?: boolean; DFCR?: boolean; }): Promise<String> {
    emptyBasket();
    const generalizedScriptsFile = Bun.file(this.outputDirectory + "/" + this.gameTitle + "/" + "generalized_scripts.md");
    let result: string = "";
    if (!(await generalizedScriptsFile.exists())) {
      replaceAndAddToBasket(generalizerToolsPossibleOutputs, "gsf_not_found");
      return returnBasket();
    } else {
      const content = await generalizedScriptsFile.text();
      let found: boolean = false;
      for (const line of content.split(/\r?\n/)) {
        if (!found) {
          if (line.trim() == scriptPath) {
            found = true;
            result += line.trim() + "\n";
          }
        } else if (line.trim() == "---") {
          break;
        } else {
          if (description && line.startsWith("Description: ")) {
            result += line + "\n";
          }
          if (PFO && line.startsWith("PFO: ")) {
            result += line + "\n";
          }
          if (DFC && line.startsWith("DFC: ")) {
            result += line + "\n";
          }
          if (DFCR && (line.startsWith("DFCR:") || line.startsWith("\t"))) {
            result += line + "\n";
          }
        }
      }
    }
    return result;
  }

  public async remove_general_block(scriptPath: string): Promise<String> {
    emptyBasket();
    const generalizedScriptsFile = Bun.file(this.outputDirectory + "/" + this.gameTitle + "/" + "generalized_scripts.md");
    if (!(await generalizedScriptsFile.exists())) {
      replaceAndAddToBasket(generalizerToolsPossibleOutputs, "gsf_not_found");
    } else {
      const tmpPath = this.outputDirectory + "/" + this.gameTitle + "/" + "generalized_scripts_tmp.md";
      if(!(await Bun.file(tmpPath).exists())) {
        const makeTmpGeneralScriptsMD = $`touch ${tmpPath}`.nothrow();
        if ((await makeTmpGeneralScriptsMD).exitCode !== 0) {
          replaceAndAddToBasket(generalizerToolsPossibleOutputs, "make_tmp_gsf_failed", [this.outputDirectory, this.gameTitle]);
        } else {
          const old_content = await generalizedScriptsFile.text();
          let found: boolean = false;
          for (const line of old_content.split(/\r?\n/)) {
            if (!found && line.trim() == scriptPath) {
              found = true;
            } else if (found && line.trim() == "---") {
              found = false;
            } else if (!found) {
              await appendFile(tmpPath, line + "\n", "utf8");
            }
          }
          await $`mv ${tmpPath} ${this.outputDirectory}/${this.gameTitle}/generalized_scripts.md`;
          replaceAndAddToBasket(generalizerToolsPossibleOutputs, "removal_done")
        }
      }
    }
    return returnBasket();
  }
}