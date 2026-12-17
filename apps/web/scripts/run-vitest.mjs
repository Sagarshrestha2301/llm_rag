import { realpathSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";

// On Windows, Vitest 5.x can load two copies of its runtime when the CLI path
// uses a lowercase drive letter while Vite normalizes the project root to an
// uppercase one. Import the CLI through its canonical path so both casings agree.
const require = createRequire(import.meta.url);
const cliPath = join(
  dirname(require.resolve("vitest/package.json")),
  "vitest.mjs",
);
const canonicalCliPath = realpathSync.native(cliPath);

await import(pathToFileURL(canonicalCliPath).href);
