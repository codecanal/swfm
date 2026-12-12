import { $ } from "bun";
import { join, dirname } from "node:path";

// For the modding step, to copy the template to the specified game directory
export async function copyModTemplate(outputDirectory: string, gameTitle: string) : Promise<String> {
    // Resolve the template relative to THIS module's location (src/tools/ -> ../skills/),
    // independent of the process working directory.
    const templatePath = join(import.meta.dir, "..", "..", "skills", "modding-template", "template.md");
    const file = Bun.file(templatePath);
    if (await file.exists()) {
        // Copy the template INTO the game directory as a file, not onto the directory path.
        const dest = join(outputDirectory, gameTitle, "mod_template.md");
        await Bun.write(dest, file);
        return `[mod]: template copied to ${dest}`;
    } else {
        return `[mod]: could't find template at ${templatePath}`;
    }
}