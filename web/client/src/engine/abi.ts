// Re-export the single authoritative TypeScript ABI used by the Wasm wrapper.
// Vite's fs.allow includes web/, so this does not duplicate constants or readers.
export * from "../../../wasm/ts/league_soccer";
