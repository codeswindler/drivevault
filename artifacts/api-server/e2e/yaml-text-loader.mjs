// Test-only: lets the API run from TypeScript source (via tsx) for coverage runs by loading
// .yaml imports as text, as the esbuild bundle does with its ".yaml": "text" loader.
import { registerHooks } from "node:module";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

registerHooks({
  load(url, context, nextLoad) {
    if (url.endsWith(".yaml")) {
      const text = readFileSync(fileURLToPath(url), "utf8");
      return { format: "module", shortCircuit: true, source: `export default ${JSON.stringify(text)};` };
    }
    return nextLoad(url, context);
  },
});
