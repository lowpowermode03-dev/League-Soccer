import type { MatchSession } from "./abi";

export type EngineKind = "compact-ts" | "canonical-wasm";

export interface EngineHandle {
  readonly session: MatchSession;
  readonly kind: EngineKind;
  readonly label: string;
  readonly isAlternative: boolean;
  dispose(): void;
}

export interface EngineLoadOptions {
  mode: EngineKind;
  wasmModuleUrl?: string;
}
