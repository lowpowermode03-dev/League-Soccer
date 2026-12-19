import { copyFile, mkdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const args = process.argv.slice(2);
function argument(name, fallback) {
  const index = args.indexOf(name);
  return index >= 0 && args[index + 1] ? args[index + 1] : fallback;
}
const source = argument("--source", process.env.LEAGUE_SOCCER_WASM_DIST);
const output = path.resolve(argument("--output", fileURLToPath(new URL("../public/wasm", import.meta.url))));
if (!source) {
  throw new Error("Usage: npm run package:wasm -- --source /path/to/canonical/dist [--output /path/to/public/wasm]. No Wasm artifact was packaged.");
}
const sourceDirectory = path.resolve(source);
const javascriptPath = path.join(sourceDirectory, "league_soccer.js");
const wasmPath = path.join(sourceDirectory, "league_soccer.wasm");
for (const file of [javascriptPath, wasmPath]) {
  const details = await stat(file).catch(() => null);
  if (!details?.isFile() || details.size === 0) {
    throw new Error(`Required canonical artifact is missing or empty: ${file}. Probe/fake/compact artifacts are not accepted.`);
  }
}
const javascript = await readFile(javascriptPath, "utf8");
if (!javascript.includes("MatchEngine")) {
  throw new Error("league_soccer.js does not contain the required MatchEngine registration; refusing to package a probe or unrelated module.");
}
const wasm = await readFile(wasmPath);
if (wasm.length < 8 || wasm[0] !== 0x00 || wasm[1] !== 0x61 || wasm[2] !== 0x73 || wasm[3] !== 0x6d) {
  throw new Error("league_soccer.wasm does not have the WebAssembly binary magic header.");
}
await mkdir(output, { recursive: true });
await copyFile(javascriptPath, path.join(output, "league_soccer.js"));
await copyFile(wasmPath, path.join(output, "league_soccer.wasm"));
console.log(`Packaged canonical candidate artifacts in ${output}. Browser/native comparison is still required before calling them validated.`);
