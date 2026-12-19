import { createHash } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { performance } from "node:perf_hooks";
import { createInputBuffer, InputWord, type MatchConfig } from "../src/engine/abi";
import { CompactEngine, COMPACT_ENGINE_LABEL } from "../src/engine/compactEngine";
import { createDemoConfig } from "../src/engine/demoConfig";

function config(): MatchConfig {
  return { ...createDemoConfig(), durationMinutes: 120 };
}

function drive(engine: CompactEngine, inputs: Float32Array, frame: number): void {
  inputs.fill(0);
  inputs[InputWord.SelectedPlayerSlot] = -1;
  inputs[InputWord.MoveX] = Math.sin(frame * 0.017) * 0.65;
  inputs[InputWord.MoveY] = Math.cos(frame * 0.011) * 0.65;
  inputs[InputWord.Sprint] = frame % 90 < 35 ? 1 : 0;
  inputs[InputWord.PassPressed] = frame % 83 === 0 ? 1 : 0;
  inputs[InputWord.ShootPressed] = frame % 127 === 0 ? 1 : 0;
  inputs[InputWord.ShootHeld] = frame % 127 < 12 ? 1 : 0;
  inputs[InputWord.Power] = frame % 127 < 12 ? (frame % 127) / 12 : 0;
  engine.stepSimulation(0.01, inputs);
}

function digest(engine: CompactEngine): string {
  const state = engine.getMatchState();
  return createHash("sha256").update(Buffer.from(state.buffer, state.byteOffset, state.byteLength)).digest("hex");
}

const iterations = Math.max(100, Number(process.env.BENCHMARK_STEPS ?? 20_000));
const determinismSteps = Math.max(100, Number(process.env.DETERMINISM_STEPS ?? 5_000));
const warmup = new CompactEngine();
const warmupInputs = createInputBuffer(1);
warmup.initMatch(config());
for (let frame = 0; frame < 500; frame += 1) drive(warmup, warmupInputs, frame);
warmup.delete();

const engine = new CompactEngine();
const inputs = createInputBuffer(1);
engine.initMatch(config());
const started = performance.now();
for (let frame = 0; frame < iterations; frame += 1) drive(engine, inputs, frame);
const elapsedMilliseconds = performance.now() - started
const hash = digest(engine);
const tick = new DataView(engine.getMatchState().buffer).getUint32(8, true);
engine.delete();

const left = new CompactEngine();
const right = new CompactEngine();
const leftInputs = createInputBuffer(1);
const rightInputs = createInputBuffer(1);
left.initMatch(config());
right.initMatch(config());
for (let frame = 0; frame < determinismSteps; frame += 1) {
  drive(left, leftInputs, frame);
  drive(right, rightInputs, frame);
}
const leftState = left.getMatchState();
const rightState = right.getMatchState();
const deterministic = Buffer.from(leftState.buffer, leftState.byteOffset, leftState.byteLength)
  .equals(Buffer.from(rightState.buffer, rightState.byteOffset, rightState.byteLength));
const determinismHash = digest(left);
left.delete();
right.delete();

const result = {
  label: COMPACT_ENGINE_LABEL,
  canonicalMatchTested: false,
  wasmTested: false,
  runtime: `Node ${process.version}`,
  fixedStepSeconds: 0.01,
  iterations,
  elapsedMilliseconds,
  stepsPerSecond: iterations * 1000 / elapsedMilliseconds,
  millisecondsPerStep: elapsedMilliseconds / iterations,
  simulatedSecondsPerRealSecond: iterations * 0.01 * 1000 / elapsedMilliseconds,
  tick,
  stateSha256: hash,
  determinism: { steps: determinismSteps, exactStateMatch: deterministic, stateSha256: determinismHash },
  note: "Compact TypeScript alternative only. These numbers are not canonical C++/Wasm or browser GPU FPS measurements.",
};
console.log(JSON.stringify(result, null, 2));
if (process.env.BENCHMARK_OUTPUT) {
  await writeFile(process.env.BENCHMARK_OUTPUT, `${JSON.stringify(result, null, 2)}\n`);
}
if (!deterministic) process.exitCode = 1;
