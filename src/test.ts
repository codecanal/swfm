import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { ImplementedGeneralizerTools, makeGeneralCodeFile } from "./tools/generalizer";

async function runTests(): Promise<void> {
  const outputDirectory = "/home/luigi/Projects/SWFM/lab";
  const gameTitle = "testing_game";
  const tools = new ImplementedGeneralizerTools(outputDirectory, gameTitle);
  const filePath = join(outputDirectory, gameTitle, "generalized_scripts.md");

  try {
    await makeGeneralCodeFile(outputDirectory, gameTitle);
    assert.equal(await Bun.file(filePath).exists(), true);

    await tools.append_general_block("a/a/a", "first one", "1", "0");
    await tools.append_general_block("a/a/b", "second one", "0", "2", "Player.fireRate");

    assert.equal(await tools.pathExists("a/a/a"), true);
    assert.equal(
      await tools.get_general_block("a/a/b"),
      "a/a/b\nDescription: second one\nPFO: 0\nDFC: 2\nDFCR:\n\tPlayer.fireRate\n",
    );
    assert.equal(
      await tools.get_general_block_property("a/a/a", { PFO: true }),
      "a/a/a\nPFO: 1\n",
    );
    assert.equal(
      await tools.get_general_block_property("a/a/b", { DFCR: true }),
      "a/a/b\nDFCR:\n\tPlayer.fireRate\n",
    );

    await tools.remove_general_block("a/a/a");
    assert.equal(await tools.pathExists("a/a/a"), false);
    assert.equal(await tools.pathExists("a/a/b"), true);
    console.log("generalizer tests passed");
  } finally {
    // TODO
  }
}

await runTests();
