import test from "node:test";
import assert from "node:assert/strict";

import {
  BALL_WORDS,
  HEADER_WORDS,
  HeaderWord,
  INPUT_WORDS_PER_CONTROLLER,
  MatchStateView,
  MatchSession,
  PLAYER_COUNT,
  PLAYER_WORDS,
  SLOT_WORDS,
  STATE_BYTE_COUNT,
  STATE_MAGIC,
  STATE_SCHEMA_VERSION,
  STATE_WORD_COUNT,
  createInputBuffer,
  isPressedInputWord,
  playerOffsetWords,
  slotOffsetWords,
} from "../build/ts/ts/league_soccer.js";

function makeState(slot = 0) {
  const buffer = new ArrayBuffer(STATE_BYTE_COUNT);
  const floats = new Float32Array(buffer);
  const integers = new DataView(buffer);
  const u32 = (word, value) => integers.setUint32(word * 4, value, true);
  const i32 = (word, value) => integers.setInt32(word * 4, value, true);
  const f32 = (word, value) => integers.setFloat32(word * 4, value, true);
  u32(HeaderWord.Magic, STATE_MAGIC);
  u32(HeaderWord.SchemaVersion, STATE_SCHEMA_VERSION);
  u32(HeaderWord.Tick, 7);
  u32(HeaderWord.CurrentSlot, slot);
  f32(HeaderWord.CurrentTimeSeconds, 0.07);
  f32(HeaderWord.PreviousTimeSeconds, 0.06);
  f32(HeaderWord.FixedDeltaSeconds, 0.01);
  f32(HeaderWord.AccumulatorSeconds, 0.0025);
  i32(HeaderWord.HomeScore, 2);
  i32(HeaderWord.AwayScore, 1);
  i32(HeaderWord.Phase, 1);
  i32(HeaderWord.ActivePlayerIndex, 21);
  i32(HeaderWord.ControllerCount, 1);
  i32(HeaderWord.PossessionTeam, 0);
  u32(HeaderWord.SlotWordCount, SLOT_WORDS);
  u32(HeaderWord.Flags, 1);
  const ball = slotOffsetWords(slot);
  floats[ball] = 12.5;
  floats[ball + 1] = -3.25;
  floats[ball + 2] = 0.11;
  for (let player = 0; player < PLAYER_COUNT; player += 1) {
    const offset = playerOffsetWords(slot, player);
    floats[offset] = player + 0.5;
    floats[offset + 16] = Math.floor(player / 11);
    floats[offset + 17] = player % 11;
  }
  return { buffer, floats, integers };
}

class FakeEngine {
  constructor() {
    this.current = makeState(1);
    this.initialized = false;
    this.deleted = false;
    this.steps = 0;
  }

  initMatch(config) {
    this.config = config;
    this.initialized = true;
  }

  stepSimulation(deltaTimeSeconds, playerInputs) {
    this.lastDelta = deltaTimeSeconds;
    this.lastInputs = playerInputs;
    this.steps += 1;
  }

  getMatchState() {
    return this.current.floats;
  }

  getControllerCount() {
    return 1;
  }

  isInitialized() {
    return this.initialized;
  }

  delete() {
    this.deleted = true;
  }
}

test("ABI constants and offsets match the 4416-byte layout", () => {
  assert.equal(STATE_WORD_COUNT, 1104);
  assert.equal(STATE_BYTE_COUNT, 4416);
  assert.equal(SLOT_WORDS, 544);
  assert.equal(slotOffsetWords(0), HEADER_WORDS);
  assert.equal(slotOffsetWords(1), 560);
  assert.equal(playerOffsetWords(0, 21), 536);
  assert.equal(playerOffsetWords(1, 21), 1080);
  assert.throws(() => slotOffsetWords(2), RangeError);
  assert.throws(() => playerOffsetWords(0, 22), RangeError);
});

test("header integers use DataView and payload subviews are zero-copy", () => {
  const engine = new FakeEngine();
  const reader = new MatchStateView(engine);
  const first = reader.refresh();
  assert.strictEqual(reader.refresh(), first, "unchanged heap views are cached");
  assert.equal(reader.tick, 7);
  assert.equal(reader.currentSlot, 1);
  assert.equal(reader.previousSlot, 0);
  assert.equal(reader.homeScore, 2);
  assert.equal(reader.awayScore, 1);
  assert.equal(reader.activePlayerIndex, 21);
  assert.equal(reader.interpolationAlpha, 0.25);

  const ball = reader.ball();
  assert.equal(ball.length, BALL_WORDS);
  assert.equal(ball[0], 12.5);
  assert.equal(ball.byteOffset, first.byteOffset + slotOffsetWords(1) * 4);
  const player = reader.player(21);
  assert.equal(player.length, PLAYER_WORDS);
  assert.equal(player[0], 21.5);
  assert.equal(player[16], 1);
  assert.equal(player[17], 10);
  assert.equal(player.byteOffset, first.byteOffset + playerOffsetWords(1, 21) * 4);
});

test("refresh replaces views when Wasm memory growth changes the heap", () => {
  const engine = new FakeEngine();
  const reader = new MatchStateView(engine);
  const oldView = reader.refresh();
  engine.current = makeState(0);
  const newView = reader.refresh();
  assert.notStrictEqual(newView, oldView);
  assert.notStrictEqual(newView.buffer, oldView.buffer);
  assert.equal(reader.currentSlot, 0);
  assert.equal(reader.ball()[0], 12.5);

  // Node can detach an ArrayBuffer just as Wasm memory growth detaches old
  // JavaScript views. The next read must acquire a fresh view automatically.
  const detachedView = reader.floats;
  structuredClone(detachedView.buffer, { transfer: [detachedView.buffer] });
  assert.equal(detachedView.byteLength, 0);
  engine.current = makeState(1);
  const afterDetach = reader.floats;
  assert.notStrictEqual(afterDetach, detachedView);
  assert.equal(afterDetach.byteLength, STATE_BYTE_COUNT);
  assert.equal(reader.currentSlot, 1);
});

test("invalid headers are rejected instead of being interpreted as floats", () => {
  const engine = new FakeEngine();
  const reader = new MatchStateView(engine);
  reader.refresh();
  engine.current.integers.setUint32(HeaderWord.Magic * 4, 0, true);
  assert.throws(() => reader.refresh(), /magic/);
});

test("input buffers have bounded records and automatic player selection", () => {
  const inputs = createInputBuffer(2);
  assert.equal(inputs.length, 2 * INPUT_WORDS_PER_CONTROLLER);
  assert.equal(inputs[15], -1);
  assert.equal(inputs[31], -1);
  assert.equal(isPressedInputWord(4), true);
  assert.equal(isPressedInputWord(3), false);
  assert.throws(() => createInputBuffer(3), RangeError);
});

test("MatchSession refreshes at init/step boundaries and destroys cleanly", () => {
  const engine = new FakeEngine();
  const session = new MatchSession(engine);
  session.initMatch({ seed: 1 });
  assert.equal(engine.initialized, true);
  const inputs = createInputBuffer(1);
  session.stepSimulation(1 / 60, inputs);
  assert.equal(engine.steps, 1);
  assert.strictEqual(engine.lastInputs, inputs);
  assert.equal(session.getMatchState().byteLength, STATE_BYTE_COUNT);
  session.delete();
  assert.equal(engine.deleted, true);
});
