import { MatchPhase, MatchStateView, PlayerWord } from "../engine/abi";
import { demoPlayerName, demoTeamName, type createDemoConfig } from "../engine/demoConfig";

type DemoConfig = ReturnType<typeof createDemoConfig>;

function element<T extends HTMLElement = HTMLElement>(id: string): T {
  const value = document.getElementById(id);
  if (!value) throw new Error(`Missing UI element #${id}`);
  return value as T;
}

const PHASE_LABELS: Readonly<Record<MatchPhase, string>> = {
  [MatchPhase.PreMatch]: "PRE-MATCH",
  [MatchPhase.FirstHalf]: "FIRST HALF",
  [MatchPhase.HalfTime]: "HALF TIME",
  [MatchPhase.SecondHalf]: "SECOND HALF",
  [MatchPhase.FullTime]: "FULL TIME",
  [MatchPhase.FirstExtraTime]: "EXTRA TIME",
  [MatchPhase.ExtraTimeBreak]: "EXTRA TIME BREAK",
  [MatchPhase.SecondExtraTime]: "EXTRA TIME",
  [MatchPhase.Penalties]: "PENALTIES",
  [MatchPhase.Final]: "FINAL",
};

export class Hud {
  private readonly homeScore = element("home-score");
  private readonly awayScore = element("away-score");
  private readonly clock = element("match-clock");
  private readonly phase = element("match-phase");
  private readonly fps = element("fps-value");
  private readonly frame = element("frame-value");
  private readonly quality = element("quality-value");
  private readonly activeName = element("active-player-name");
  private readonly activeMeta = element("active-player-meta");
  private readonly stamina = element("stamina-fill");
  private readonly power = element("power-value");
  private readonly powerFill = element("power-fill");
  private readonly powerHud = element("power-hud");
  private readonly inputDevice = element("input-device");
  private readonly toast = element("toast");
  private toastTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    element("home-name").textContent = demoTeamName(0);
    element("away-name").textContent = demoTeamName(1);
  }

  update(
    state: MatchStateView,
    config: DemoConfig,
    fps: number,
    frameMilliseconds: number,
    power: number,
    device: string,
    quality: string,
  ): void {
    this.homeScore.textContent = String(state.homeScore);
    this.awayScore.textContent = String(state.awayScore);
    const totalSeconds = Math.max(0, Math.floor(state.currentTimeSeconds));
    const minutes = Math.floor(totalSeconds / 60).toString().padStart(2, "0");
    const seconds = (totalSeconds % 60).toString().padStart(2, "0");
    this.clock.textContent = `${minutes}:${seconds}`;
    this.phase.textContent = PHASE_LABELS[state.phase] ?? "MATCH";
    this.fps.textContent = fps > 0 ? String(Math.round(fps)) : "--";
    this.frame.textContent = frameMilliseconds > 0 ? `${frameMilliseconds.toFixed(1)}ms` : "--";
    this.quality.textContent = quality;
    this.inputDevice.textContent = device;
    this.power.textContent = `${Math.round(power * 100)}%`;
    this.powerFill.style.width = `${Math.max(0, Math.min(1, power)) * 100}%`;
    this.powerHud.classList.toggle("is-charging", power > 0.001);

    const active = state.activePlayerIndex;
    if (active >= 0 && active < 22) {
      const team = Math.floor(active / 11) as 0 | 1;
      const slot = active % 11;
      const playerConfig = (team === 0 ? config.home : config.away).players[slot];
      const words = state.player(active);
      this.activeName.textContent = demoPlayerName(team, slot);
      this.activeMeta.textContent = `${playerConfig.role} · ${demoTeamName(team)} · ${words[PlayerWord.Speed].toFixed(1)} m/s`;
      this.stamina.style.width = `${Math.max(0, Math.min(1, words[PlayerWord.Stamina])) * 100}%`;
    } else {
      this.activeName.textContent = "--";
      this.activeMeta.textContent = "NO ACTIVE CONTROLLER";
      this.stamina.style.width = "0%";
    }
  }

  showToast(message: string, durationMilliseconds = 3600): void {
    this.toast.textContent = message;
    this.toast.classList.add("is-visible");
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => this.toast.classList.remove("is-visible"), durationMilliseconds);
  }
}
