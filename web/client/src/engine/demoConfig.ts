import type { MatchConfig, PlayerConfig, TeamConfig, TeamId, Vec3Tuple } from "./abi";

const HOME_NAMES = [
  "A. Keeper", "D. Silva", "M. Chen", "J. Okafor", "L. Martin",
  "R. Patel", "T. Müller", "S. Rossi", "K. Mensah", "E. Dubois", "N. Silva",
];
const AWAY_NAMES = [
  "B. Goal", "P. Jones", "C. Garcia", "H. Kim", "F. Smith",
  "O. Haddad", "V. Petrov", "G. Costa", "I. Novak", "W. Brown", "Y. Tanaka",
];

const HOME_FORMATION: Vec3Tuple[] = [
  [-50, 0, 0], [-34, -22, 0], [-36, -8, 0], [-36, 8, 0], [-34, 22, 0],
  [-12, -24, 0], [-8, -8, 0], [-8, 8, 0], [-12, 24, 0], [18, -10, 0], [20, 10, 0],
];

function roleForSlot(slot: number): string {
  if (slot === 0) return "GK";
  if (slot <= 4) return "DEF";
  if (slot <= 8) return "MID";
  return "FWD";
}

function makeTeam(team: TeamId): TeamConfig {
  const names = team === 0 ? HOME_NAMES : AWAY_NAMES;
  const players: PlayerConfig[] = names.map((name, slot) => {
    const homePosition = HOME_FORMATION[slot] ?? [0, 0, 0];
    const formationPosition: Vec3Tuple = team === 0
      ? [...homePosition]
      : [-homePosition[0], -homePosition[1], homePosition[2]];
    const role = roleForSlot(slot);
    return {
      id: `${team}-${slot}`,
      role,
      formationPosition,
      goalkeeper: slot === 0,
      attributes: {
        pace: role === "FWD" ? 88 : role === "MID" ? 82 : 76,
        passing: role === "MID" ? 88 : 76,
        shooting: role === "FWD" ? 88 : role === "MID" ? 76 : 62,
      },
    };
  });
  return {
    id: team === 0 ? "north-city" : "south-atletic",
    players,
    tactics: { pressing: 0.55, width: 0.62, tempo: 0.58 },
    setPieces: { cornerDelivery: 0.5, freeKickPower: 0.55 },
  };
}

/**
 * A valid-shaped demo DTO, not a canonical team/animation asset pack.
 * The compact engine only needs formation and controller values; a canonical
 * Wasm engine may reject this placeholder animation pack and must say so.
 */
export function createDemoConfig(): MatchConfig {
  return {
    seed: 0x1ea60,
    durationMinutes: 2,
    wind: [0.35, -0.1, 0],
    wetness: 0.18,
    home: makeTeam(0),
    away: makeTeam(1),
    controllers: [{ team: 0, playerSlot: -1 }],
    animationPack: new Uint8Array([0x4c, 0x53, 0x41, 0x01]),
  };
}

export function demoTeamName(team: TeamId): string {
  return team === 0 ? "NORTH CITY" : "SOUTH ATLETIC";
}

export function demoPlayerName(team: TeamId, slot: number): string {
  const names = team === 0 ? HOME_NAMES : AWAY_NAMES;
  return names[slot] ?? `Player ${slot + 1}`;
}
