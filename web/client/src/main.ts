import "./style.css";
import { engineModeFromLocation, loadEngine } from "./engine/loadEngine";
import { createDemoConfig } from "./engine/demoConfig";
import type { EngineHandle, EngineKind } from "./engine/types";
import { InputController } from "./input/inputController";
import { MatchRenderer } from "./render/matchRenderer";
import { Radar } from "./render/radar";
import { Hud } from "./ui/hud";

interface Diagnostics {
  engine: EngineKind;
  label: string;
  tick: number;
  score: [number, number];
  phase: number;
  fps: number;
  frameMilliseconds: number;
  camera: string;
  quality: string;
  paused: boolean;
  modelNotice: string;
  render: { calls: number; triangles: number; geometries: number; textures: number };
}

declare global {
  interface Window {
    __LEAGUE_SOCCER_DIAGNOSTICS__?: () => Diagnostics;
  }
}

function requiredElement(id: string): HTMLElement {
  const value = document.getElementById(id);
  if (!value) throw new Error(`The League-Soccer UI shell is missing #${id}`);
  return value;
}

const app = requiredElement("app");
const viewport = requiredElement("viewport");
const loadingScreen = requiredElement("loading-screen");
const errorScreen = requiredElement("error-screen");
const loadingMessage = requiredElement("loading-message");
const errorMessage = requiredElement("error-message");
const engineBadge = requiredElement("engine-badge");
const pauseButton = requiredElement("pause-button") as HTMLButtonElement;
const cameraButton = requiredElement("camera-button") as HTMLButtonElement;
const fallbackButton = requiredElement("compact-fallback-button") as HTMLButtonElement;

let handle: EngineHandle | null = null;
let renderer: MatchRenderer | null = null;
let input: InputController | null = null;
let radar: Radar | null = null;
let hud: Hud | null = null;
let config = createDemoConfig();
let animationFrame = 0;
let generation = 0;
let paused = false;
let lastFrameTime = 0;
let fps = 0;
let frameMilliseconds = 0;
let quality = "HIGH";
let qualityScale = 1.75;
let adaptiveQuality = true;
let performanceWindowStart = 0;
let performanceFrames = 0;
let performanceMilliseconds = 0;
let radarFrame = 0;

function setLoading(message: string): void {
  loadingScreen.hidden = false;
  errorScreen.hidden = true;
  loadingMessage.textContent = message;
  app.dataset.engine = "loading";
}

function showError(error: unknown): void {
  const message = error instanceof Error ? error.message : String(error);
  console.error("League-Soccer web client stopped", error);
  loadingScreen.hidden = true;
  errorScreen.hidden = false;
  errorMessage.textContent = `${message} No alternative engine was substituted automatically.`;
  app.dataset.engine = "error";
  engineBadge.textContent = "ENGINE UNAVAILABLE";
  engineBadge.removeAttribute("data-kind");
}

function stop(): void {
  generation += 1;
  if (animationFrame) cancelAnimationFrame(animationFrame);
  animationFrame = 0;
  input?.dispose();
  renderer?.dispose();
  handle?.dispose();
  input = null;
  radar = null;
  hud = null;
  renderer = null;
  handle = null;
  viewport.replaceChildren();
  window.__LEAGUE_SOCCER_DIAGNOSTICS__ = undefined;
}

async function start(mode: EngineKind, wasmModuleUrl?: string): Promise<void> {
  stop();
  const ownGeneration = generation;
  paused = false;
  quality = "HIGH";
  qualityScale = 1.75;
  const query = new URLSearchParams(window.location.search);
  const requestedQuality = query.get("quality");
  const hasFixedQuality = requestedQuality === "low" || requestedQuality === "medium" || requestedQuality === "high";
  // An explicit quality is fixed for reproducible profiling. adaptive=1 can
  // opt back in; adaptive=0 always disables automatic quality changes.
  adaptiveQuality = query.get("adaptive") === "1" || (!hasFixedQuality && query.get("adaptive") !== "0");
  pauseButton.innerHTML = "PAUSE <kbd>P</kbd>";
  config = createDemoConfig();
  setLoading(mode === "canonical-wasm" ? "Loading the requested canonical Wasm module…" : "Starting the explicitly labeled compact TS demo…");
  try {
    const nextHandle = await loadEngine({ mode, config, wasmModuleUrl });
    if (ownGeneration !== generation) {
      nextHandle.dispose();
      return;
    }
    handle = nextHandle;
    loadingMessage.textContent = "Loading the rigged placeholder and building the stadium…";
    const nextRenderer = await MatchRenderer.create(viewport);
    if (ownGeneration !== generation) {
      nextRenderer.dispose();
      return;
    }
    renderer = nextRenderer;
    if (requestedQuality === "low" || requestedQuality === "medium" || requestedQuality === "high") {
      qualityScale = requestedQuality === "low" ? 0.65 : requestedQuality === "medium" ? 1 : 1.75;
      quality = requestedQuality.toUpperCase();
      renderer.setQuality(qualityScale);
    }
    input = new InputController();
    radar = new Radar(document.getElementById("minimap") as HTMLCanvasElement);
    hud = new Hud();
    engineBadge.textContent = handle.label;
    engineBadge.dataset.kind = handle.kind;
    engineBadge.title = `${handle.label}. ${handle.isAlternative ? "Alternative simulation only; canonical C++ match is not running." : "Canonical module loaded through the Phase 2 ABI."}`;
    app.dataset.engine = handle.kind;
    document.title = handle.isAlternative ? "Compact TS demo — not canonical / not Wasm | League-Soccer" : "Canonical Wasm | League-Soccer";
    loadingScreen.hidden = true;
    errorScreen.hidden = true;
    cameraButton.innerHTML = `CAMERA · ${renderer.cameraLabel} <kbd>C</kbd>`;
    hud.showToast(handle.isAlternative
      ? `${handle.label}. ${renderer.modelNotice}. Canonical C++ match is not running.`
      : `Canonical module connected. ${renderer.modelNotice}.`, 8000);
    lastFrameTime = performance.now();
    performanceWindowStart = lastFrameTime;
    performanceFrames = 0;
    performanceMilliseconds = 0;
    window.__LEAGUE_SOCCER_DIAGNOSTICS__ = () => {
      if (!handle || !renderer) throw new Error("Engine is not running");
      return {
        engine: handle.kind,
        label: handle.label,
        tick: handle.session.state.tick,
        score: [handle.session.state.homeScore, handle.session.state.awayScore],
        phase: handle.session.state.phase,
        fps,
        frameMilliseconds,
        camera: renderer.cameraLabel,
        quality,
        paused,
        modelNotice: renderer.modelNotice,
        render: renderer.renderInfo,
      };
    };
    animationFrame = requestAnimationFrame(frame);
  } catch (error) {
    if (ownGeneration !== generation) return;
    stop();
    showError(error);
  }
}

function frame(now: number): void {
  if (!handle || !renderer || !input || !hud || !radar) return;
  const rawDelta = Math.max(0, (now - lastFrameTime) / 1000);
  lastFrameTime = now;
  const delta = Math.min(rawDelta, 0.1);
  const started = performance.now();
  try {
    if (!paused) {
      input.sample(delta);
      handle.session.stepSimulation(delta, input.inputs);
      input.afterStep();
    } else {
      input.sample(0);
    }
    renderer.render(handle.session.state, paused ? 0 : delta);
    if (radarFrame++ % 2 === 0) radar.draw(handle.session.state);
    hud.update(handle.session.state, config, fps, frameMilliseconds, input.power, input.inputDevice, quality);
    frameMilliseconds = performance.now() - started;

    performanceFrames += 1;
    performanceMilliseconds += frameMilliseconds;
    if (now - performanceWindowStart >= 600) {
      fps = performanceFrames * 1000 / (now - performanceWindowStart);
      const averageFrame = performanceMilliseconds / performanceFrames;
      frameMilliseconds = averageFrame;
      performanceWindowStart = now;
      performanceFrames = 0;
      performanceMilliseconds = 0;
      // Adaptive resolution is only a renderer quality change, never an engine
      // substitution or a change to the fixed simulation step. ?adaptive=0
      // keeps a fixed quality for comparable profiling runs.
      if (adaptiveQuality) {
        if (fps < 28 && qualityScale > 0.7) {
          qualityScale = Math.max(0.65, qualityScale - 0.35);
          quality = qualityScale < 0.8 ? "LOW" : "MEDIUM";
          renderer.setQuality(qualityScale);
        } else if (fps > 56 && qualityScale < 1.75) {
          qualityScale = Math.min(1.75, qualityScale + 0.15);
          quality = qualityScale >= 1.5 ? "HIGH" : "MEDIUM";
          renderer.setQuality(qualityScale);
        }
      }
    }
  } catch (error) {
    stop();
    showError(error);
    return;
  }
  animationFrame = requestAnimationFrame(frame);
}

pauseButton.addEventListener("click", () => {
  paused = !paused;
  pauseButton.innerHTML = paused ? "RESUME <kbd>P</kbd>" : "PAUSE <kbd>P</kbd>";
  app.dataset.paused = String(paused);
});
cameraButton.addEventListener("click", () => {
  if (!renderer) return;
  cameraButton.innerHTML = `CAMERA · ${renderer.cycleCamera()} <kbd>C</kbd>`;
});
window.addEventListener("keydown", (event) => {
  if (event.repeat) return;
  if (event.code === "KeyP") pauseButton.click();
  if (event.code === "KeyC") cameraButton.click();
});
fallbackButton.addEventListener("click", () => {
  const url = new URL(window.location.href);
  url.searchParams.set("engine", "compact-ts");
  url.searchParams.delete("module");
  window.history.replaceState({}, "", url);
  void start("compact-ts");
});
window.addEventListener("pagehide", stop);

try {
  const requested = engineModeFromLocation(window.location);
  void start(requested.mode, requested.wasmModuleUrl);
} catch (error) {
  showError(error);
}
