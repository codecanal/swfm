import { $ } from "bun";

// For the modding step, to copy the template to the specified game directory
export async function copyModTemplate(outputDirectory: string, gameTitle: string) : Promise<void> {
    let file = Bun.file("../../skills/modding-template/template.md");
    if (await file.exists()) {
        let copyTo = await $`echo ${file.text} > ${outputDirectory}/${gameTitle}`.quiet().nothrow();
        if (copyTo.exitCode !== 0) {
            console.error("[mod]: copying the mod template to the game output directory failed, please check you paths and permission.");
        }
    } else {
        console.error("[mod]: could't find skills/modding-template/template.md");
    }
}