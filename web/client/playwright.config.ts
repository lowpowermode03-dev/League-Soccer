import { defineConfig } from "@playwright/test";
import chromium, { inflate, setupLambdaEnvironment } from "@sparticuz/chromium";
import { fileURLToPath } from "node:url";

// The sandbox cannot reach cdn.playwright.dev. The npm-packaged headless
// Chromium is an explicit test-only alternative; normal development can set
// CHROMIUM_EXECUTABLE_PATH to any local Chrome/Chromium binary instead.
const bundled = !process.env.CHROMIUM_EXECUTABLE_PATH;
const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? "http://127.0.0.1:5173";
let executablePath = process.env.CHROMIUM_EXECUTABLE_PATH;
if (bundled) {
  executablePath = await chromium.executablePath();
  const libraries = await inflate(fileURLToPath(new URL("./node_modules/@sparticuz/chromium/bin/al2023.tar.br", import.meta.url)));
  setupLambdaEnvironment(`${libraries}/lib`);
}

export default defineConfig({
  testDir: "./tests/browser",
  fullyParallel: false,
  workers: 1,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: [["list"]],
  use: {
    baseURL,
    headless: true,
    viewport: { width: 1100, height: 760 },
    launchOptions: {
      executablePath,
      args: bundled
        ? [...chromium.args, "--no-sandbox", "--enable-unsafe-swiftshader"]
        : ["--no-sandbox", "--enable-unsafe-swiftshader"],
    },
  },
  webServer: process.env.PLAYWRIGHT_BASE_URL ? undefined : {
    command: "npm run dev -- --host 0.0.0.0 --port 5173",
    url: "http://127.0.0.1:5173",
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
