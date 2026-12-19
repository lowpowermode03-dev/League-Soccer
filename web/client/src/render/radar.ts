import { BallWord, MatchStateView, PLAYER_COUNT, PlayerWord } from "../engine/abi";
import { PITCH } from "../engine/compactEngine";

/** Canvas radar reads the same flat state as the 3D view; no second sim copy. */
export class Radar {
  private readonly context: CanvasRenderingContext2D;

  constructor(private readonly canvas: HTMLCanvasElement) {
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Radar requires a 2D canvas context");
    this.context = context;
  }

  draw(state: MatchStateView): void {
    const context = this.context;
    const width = this.canvas.width;
    const height = this.canvas.height;
    const marginX = 16;
    const marginY = 12;
    const x = (value: number) => marginX + (value + 60) / 120 * (width - marginX * 2);
    const y = (value: number) => marginY + (value + 40) / 80 * (height - marginY * 2);
    context.clearRect(0, 0, width, height);
    context.fillStyle = "rgba(4, 20, 27, 0.92)";
    context.fillRect(0, 0, width, height);
    context.fillStyle = "#0d5b40";
    context.fillRect(x(-55), y(-36), x(55) - x(-55), y(36) - y(-36));
    context.strokeStyle = "rgba(194, 255, 225, 0.58)";
    context.lineWidth = 1.5;
    context.strokeRect(x(-55), y(-36), x(55) - x(-55), y(36) - y(-36));
    context.beginPath();
    context.moveTo(x(0), y(-36));
    context.lineTo(x(0), y(36));
    context.stroke();
    context.beginPath();
    context.arc(x(0), y(0), 18, 0, Math.PI * 2);
    context.stroke();
    for (const side of [-1, 1]) {
      context.strokeRect(
        Math.min(x(side * 55), x(side * 38.5)), y(-20.15),
        Math.abs(x(side * 38.5) - x(side * 55)), y(20.15) - y(-20.15),
      );
      context.strokeStyle = "rgba(255,255,255,0.8)";
      context.beginPath();
      context.moveTo(x(side * PITCH.halfLength), y(-PITCH.goalHalfWidth));
      context.lineTo(x(side * (PITCH.halfLength + PITCH.goalDepth)), y(-PITCH.goalHalfWidth));
      context.lineTo(x(side * (PITCH.halfLength + PITCH.goalDepth)), y(PITCH.goalHalfWidth));
      context.lineTo(x(side * PITCH.halfLength), y(PITCH.goalHalfWidth));
      context.stroke();
    }

    const floats = state.floats;
    const slot = state.currentSlot;
    for (let index = 0; index < PLAYER_COUNT; index += 1) {
      const offset = state.playerOffset(index, slot);
      const team = floats[offset + PlayerWord.TeamId];
      const controlled = floats[offset + PlayerWord.Controlled] > 0.5;
      const px = x(floats[offset + PlayerWord.PositionX]);
      const py = y(floats[offset + PlayerWord.PositionY]);
      context.beginPath();
      context.arc(px, py, controlled ? 5 : 3.5, 0, Math.PI * 2);
      context.fillStyle = team === 0 ? "#55e6c1" : "#ff9464";
      context.fill();
      if (controlled) {
        context.strokeStyle = "#ffffff";
        context.lineWidth = 1.5;
        context.stroke();
      }
    }
    const ball = state.ballOffset(slot);
    context.beginPath();
    context.arc(x(floats[ball + BallWord.PositionX]), y(floats[ball + BallWord.PositionY]), 3.2, 0, Math.PI * 2);
    context.fillStyle = "#ffffff";
    context.fill();
    context.strokeStyle = "#07131d";
    context.lineWidth = 1;
    context.stroke();
  }
}
