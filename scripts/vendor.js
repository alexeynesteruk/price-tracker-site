// Pages serves the repository directly. Keep the published chart and licenses
// reproducible from the lockfile without requiring a build on every data update.
import { readFileSync, writeFileSync } from "node:fs";
import { strictEqual } from "node:assert";

const read = (path) => readFileSync("node_modules/" + path, "utf8");
const files = {
  "vendor/chart.umd.min.js": read("chart.js/dist/chart.umd.min.js").replace(/^\/\/# sourceMappingURL=.*\n?$/m, ""),
  "vendor/LICENSE.txt": read("chart.js/LICENSE.md") + "\n" + read("@kurkle/color/LICENSE"),
};
for (const [path, content] of Object.entries(files)) {
  if (process.argv.includes("--check")) {
    strictEqual(readFileSync(path, "utf8"), content, path + " is outdated. Run npm run vendor.");
  } else {
    writeFileSync(path, content);
  }
}
