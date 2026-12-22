import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";

/**
 * The conformance suite of `@antelopejs/interface-auth` signs its tokens
 * through the module under test, which this one refuses. Naming the files
 * leaves that suite out.
 */
const files = readdirSync("dist/test")
  .filter((file) => file.endsWith(".test.js") && file !== "antelope.test.js")
  .flatMap((file) => ["-f", `dist/test/${file}`]);

const { status } = spawnSync(
  "pnpm",
  ["exec", "ajs", "module", "test", ".", "--timeout", "30000", ...files],
  { stdio: "inherit", shell: true },
);
process.exit(status ?? 1);
