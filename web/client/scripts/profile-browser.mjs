import { writeFile } from "node:fs/promises";
import { chromium as playwrightChromium } from "@playwright/test";
import chromium, { inflate, setupLambdaEnvironment } from "@sparticuz/chromium";
import { fileURLToPath } from "node:url";

const url = process.env.PROFILE_URL ?? "http://127.0.0.1:4173/?quality=low";
const seconds = Math.max(2, Number(process.env.PROFILE_SECONDS ?? 6));
const output = process.env.PROFILE_OUTPUT;
let executablePath = process.env.CHROMIUM_EXECUTABLE_PATH;
let args = ["--no-sandbox", "--enable-unsafe-swiftshader"];
if (!executablePath) {
  executablePath = await chromium.executablePath();
  const libraries = await inflate(fileURLToPath(new URL("../node_modules/@sparticuz/chromium/bin/al2023.tar.br", import.meta.url)));
  setupLambdaEnvironment(`${libraries}/lib`);
  args = [...chromium.args, "--no-sandbox", "--enable-unsafe-swiftshader"];
}
const browser = await playwrightChromium.launch({ executablePath, headless: true, args });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
const errors = [];
page.on("pageerror", (error) => errors.push(error.message));
page.on("console", (message) => { if (message.type() === "error") errors.push(message.text()); });
await page.goto(url, { waitUntil: "networkidle", timeout: 60_000 });
await page.waitForFunction(() => window.__LEAGUE_SOCCER_DIAGNOSTICS__?.().tick > 2, { timeout: 30_000 });
await page.waitForTimeout(1500); // warm up shaders and the first quality window
const samples = [];
const started = Date.now();
let previousTick = await page.evaluate(() => window.__LEAGUE_SOCCER_DIAGNOSTICS__().tick);
let previousTime = started;
for (let index = 0; index < seconds; index += 1) {
  await page.waitForTimeout(1000);
  const sample = await page.evaluate(() => {
    const diagnostics = window.__LEAGUE_SOCCER_DIAGNOSTICS__();
    const canvas = document.querySelector("#viewport canvas");
    const gl = canvas?.getContext("webgl2") ?? canvas?.getContext("webgl");
    const extension = gl?.getExtension("WEBGL_debug_renderer_info");
    return {
      diagnostics,
      webglRenderer: gl && extension ? gl.getParameter(extension.UNMASKED_RENDERER_WEBGL) : "unavailable",
    };
  });
  const now = Date.now();
  samples.push({
    ...sample,
    measuredFps: sample.diagnostics.fps,
    measuredCpuMilliseconds: sample.diagnostics.frameMilliseconds,
    simulationTicksPerSecond: (sample.diagnostics.tick - previousTick) * 1000 / (now - previousTime),
  });
  previousTick = sample.diagnostics.tick;
  previousTime = now;
}
const last = samples.at(-1);
const average = (key) => samples.reduce((sum, sample) => sum + sample[key], 0) / samples.length;
const result = {
  url,
  sampledSeconds: seconds,
  engine: last?.diagnostics.engine,
  label: last?.diagnostics.label,
  canonicalMatchTested: false,
  wasmTested: false,
  webglRenderer: last?.webglRenderer,
  softwareRenderer: /swiftshader|llvmpipe|software/i.test(last?.webglRenderer ?? ""),
  averageReportedFps: average("measuredFps"),
  minimumReportedFps: Math.min(...samples.map((sample) => sample.measuredFps)),
  maximumReportedFps: Math.max(...samples.map((sample) => sample.measuredFps)),
  averageCpuMilliseconds: average("measuredCpuMilliseconds"),
  averageSimulationTicksPerSecond: average("simulationTicksPerSecond"),
  lastRenderInfo: last?.diagnostics.render,
  errors,
  samples,
  note: "Headless Chromium profile of the compact TS demo only. SwiftShader/software FPS is not a hardware GPU or canonical Wasm 60 FPS certification.",
};
console.log(JSON.stringify(result, null, 2));
if (output) await writeFile(output, `${JSON.stringify(result, null, 2)}\n`);
await browser.close();
if (errors.length > 0) process.exitCode = 1;
