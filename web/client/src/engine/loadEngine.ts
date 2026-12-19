import {
  createMatchSession,
  type LeagueSoccerModule,
  type MatchConfig,
  MatchSession,
} from "./abi";
import { COMPACT_ENGINE_LABEL, CompactEngine } from "./compactEngine";
import type { EngineHandle, EngineKind } from "./types";

export interface LoadEngineOptions {
  mode: EngineKind;
  config: MatchConfig;
  /** Explicit Emscripten JS module URL for ?engine=wasm. */
  wasmModuleUrl?: string;
}

function asModule(value: unknown): LeagueSoccerModule {
  if (typeof value === "function") {
    throw new Error("The Wasm module factory must be awaited before creating a match");
  }
  const candidate = value as Partial<LeagueSoccerModule> | null;
  if (!candidate || typeof candidate.MatchEngine !== "function") {
    throw new Error("The loaded module does not export the required MatchEngine embind class");
  }
  return candidate as LeagueSoccerModule;
}

/**
 * Load exactly the requested engine. In particular, the Wasm branch never
 * catches a module/load/initialization error and substitutes CompactEngine.
 */
export async function loadEngine(options: LoadEngineOptions): Promise<EngineHandle> {
  if (options.mode === "compact-ts") {
    const session = new MatchSession(new CompactEngine());
    try {
      session.initMatch(options.config);
    } catch (error) {
      session.delete();
      throw error;
    }
    return {
      session,
      kind: "compact-ts",
      label: COMPACT_ENGINE_LABEL,
      isAlternative: true,
      dispose: () => session.delete(),
    };
  }

  const moduleUrl = options.wasmModuleUrl || "/wasm/league_soccer.js";
  const resolvedUrl = new URL(moduleUrl, globalThis.location?.href ?? "https://example.invalid/").href;
  // Vite cannot analyze a runtime-selected Emscripten artifact. The deployment
  // must copy the real JS/Wasm pair to this URL; no demo fallback is allowed.
  const imported = await import(/* @vite-ignore */ resolvedUrl) as Record<string, unknown>;
  const exported = imported.default ?? imported;
  const moduleValue = typeof exported === "function"
    ? await (exported as (options?: object) => Promise<unknown>)({
        locateFile: (path: string) => new URL(path, resolvedUrl).href,
      })
    : exported;
  const module = asModule(moduleValue);
  const session = createMatchSession(module);
  // If canonical config validation fails, this error deliberately reaches the
  // visible error screen rather than being hidden by a compact simulation.
  try {
    session.initMatch(options.config);
  } catch (error) {
    session.delete();
    throw error;
  }
  return {
    session,
    kind: "canonical-wasm",
    label: "Canonical C++ / Wasm",
    isAlternative: false,
    dispose: () => session.delete(),
  };
}

export function engineModeFromLocation(location: Location): { mode: EngineKind; wasmModuleUrl?: string } {
  const parameters = new URLSearchParams(location.search);
  const requested = parameters.get("engine");
  if (requested === null || requested === "compact" || requested === "compact-ts") {
    return { mode: "compact-ts" };
  }
  if (requested === "wasm" || requested === "canonical") {
    return { mode: "canonical-wasm", wasmModuleUrl: parameters.get("module") ?? undefined };
  }
  throw new Error(`Unknown engine '${requested}'. Use ?engine=compact-ts or ?engine=wasm&module=/wasm/league_soccer.js`);
}

// Type-only assertion: keeps the session type in this adapter's public API
// aligned with the Phase 2 contract as it evolves.
export type EngineSession = MatchSession;
