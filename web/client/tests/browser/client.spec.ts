import { expect, test, type Page } from "@playwright/test";

interface Diagnostics {
  engine: string;
  label: string;
  tick: number;
  score: [number, number];
  fps: number;
  quality: string;
  camera: string;
  modelNotice: string;
}

type DiagnosticWindow = Window & { __LEAGUE_SOCCER_DIAGNOSTICS__?: () => Diagnostics };

async function diagnostics(page: Page): Promise<Diagnostics | undefined> {
  return page.evaluate(() => (window as DiagnosticWindow).__LEAGUE_SOCCER_DIAGNOSTICS__?.());
}

async function waitForTick(page: Page, minimum = 3): Promise<void> {
  await page.waitForFunction((tick) => ((window as DiagnosticWindow).__LEAGUE_SOCCER_DIAGNOSTICS__?.().tick ?? 0) >= tick, minimum, { timeout: 30_000 });
}

test("loads the labeled compact engine, rigged glTF, and two live canvases", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => { if (message.type() === "error") errors.push(message.text()); });
  await page.goto("/?quality=low");
  await expect(page.locator("#app")).toHaveAttribute("data-engine", "compact-ts");
  await expect(page.locator("#loading-screen")).toBeHidden();
  await expect(page.locator("#engine-badge")).toHaveText("Compact TS demo — not canonical / not Wasm");
  await expect(page.locator("canvas")).toHaveCount(2);
  await waitForTick(page);
  const first = await diagnostics(page);
  await page.waitForTimeout(250);
  const second = await diagnostics(page);
  expect(first?.engine).toBe("compact-ts");
  expect(first?.modelNotice).toContain("Rigged glTF");
  expect(second!.tick).toBeGreaterThan(first!.tick);
  expect(errors).toEqual([]);
});

test("keyboard controls charge shots, change camera, and pause the fixed clock", async ({ page }) => {
  await page.goto("/?quality=low");
  await expect(page.locator("#app")).toHaveAttribute("data-engine", "compact-ts");
  await waitForTick(page);
  await page.keyboard.down("w");
  await page.waitForTimeout(180);
  await page.keyboard.up("w");
  await page.keyboard.down("l");
  await expect(page.locator("#power-hud")).toHaveClass(/is-charging/);
  await expect(page.locator("#power-value")).not.toHaveText("0%");
  await page.keyboard.up("l");
  await page.keyboard.press("c");
  await expect(page.locator("#camera-button")).toContainText("TACTICAL");
  await page.keyboard.press("p");
  await expect(page.locator("#pause-button")).toContainText("RESUME");
  await page.waitForTimeout(100);
  const pausedTick = (await diagnostics(page))!.tick;
  await page.waitForTimeout(300);
  expect((await diagnostics(page))!.tick).toBe(pausedTick);
  await page.keyboard.press("p");
  await page.waitForFunction((tick) => ((window as DiagnosticWindow).__LEAGUE_SOCCER_DIAGNOSTICS__?.().tick ?? 0) > tick, pausedTick);
});

test("maps a simulated standard gamepad through the same input ABI", async ({ page }) => {
  await page.addInitScript(() => {
    const buttons = Array.from({ length: 16 }, () => ({ pressed: false, value: 0 }));
    const gamepad = { axes: [0, 0, 0, 0], buttons, connected: true, index: 0, id: "Playwright standard pad", mapping: "standard", timestamp: 0 };
    Object.defineProperty(navigator, "getGamepads", { configurable: true, value: () => [gamepad] });
    (window as unknown as { __testGamepad: typeof gamepad }).__testGamepad = gamepad;
  });
  await page.goto("/?quality=low");
  await expect(page.locator("#app")).toHaveAttribute("data-engine", "compact-ts");
  await expect(page.locator("#input-device")).toHaveText("GAMEPAD");
  await page.evaluate(() => { (window as unknown as { __testGamepad: { axes: number[] } }).__testGamepad.axes[1] = -1; });
  await page.waitForTimeout(180);
  await page.evaluate(() => { (window as unknown as { __testGamepad: { axes: number[] } }).__testGamepad.axes[1] = 0; });
  await page.evaluate(() => {
    const pad = (window as unknown as { __testGamepad: { buttons: { pressed: boolean; value: number }[] } }).__testGamepad;
    pad.buttons[7] = { pressed: true, value: 1 };
  });
  await expect(page.locator("#power-hud")).toHaveClass(/is-charging/);
  await expect(page.locator("#power-value")).not.toHaveText("0%");
  await page.evaluate(() => {
    const pad = (window as unknown as { __testGamepad: { buttons: { pressed: boolean; value: number }[] } }).__testGamepad;
    pad.buttons[7] = { pressed: false, value: 0 };
    pad.buttons[3] = { pressed: true, value: 1 };
  });
  await page.waitForTimeout(100);
  await page.evaluate(() => {
    const pad = (window as unknown as { __testGamepad: { buttons: { pressed: boolean; value: number }[] } }).__testGamepad;
    pad.buttons[3] = { pressed: false, value: 0 };
  });
});

test("an explicit quality remains fixed unless adaptive mode is re-enabled", async ({ page }) => {
  await page.goto("/?quality=high");
  await expect(page.locator("#app")).toHaveAttribute("data-engine", "compact-ts");
  await waitForTick(page);
  // SwiftShader is below the adaptive downward threshold. A fixed high query
  // must not silently drift to medium/low during the profiling window.
  await page.waitForTimeout(900);
  expect((await diagnostics(page))?.quality).toBe("HIGH");
  await page.goto("/?quality=high&adaptive=0");
  await expect(page.locator("#app")).toHaveAttribute("data-engine", "compact-ts");
  await waitForTick(page);
  expect((await diagnostics(page))?.quality).toBe("HIGH");
});

test("?engine=wasm fails visibly and never silently substitutes the demo", async ({ page }) => {
  await page.goto("/?engine=wasm");
  await expect(page.locator("#app")).toHaveAttribute("data-engine", "error");
  await expect(page.locator("#error-screen")).toBeVisible();
  await expect(page.locator("#error-message")).toContainText("No alternative engine was substituted automatically");
  await expect(page.locator("#engine-badge")).toHaveText("ENGINE UNAVAILABLE");
  expect(await diagnostics(page)).toBeUndefined();
  // This click is an explicit user choice, not an automatic fallback.
  await page.locator("#compact-fallback-button").click();
  await expect(page.locator("#app")).toHaveAttribute("data-engine", "compact-ts");
  await expect(page.locator("#engine-badge")).toHaveText("Compact TS demo — not canonical / not Wasm");
});
