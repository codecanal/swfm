import { decompiler } from "./tools/decompiler";
import { homedir } from "os";

class UnitaryTest {
  constructor() {
    console.log("starting unitary tests");
  }

  decompilerTest(swfFile: string, outputDirectory: string) {
    decompiler(swfFile, outputDirectory);
  }
}

const UT = new UnitaryTest();
