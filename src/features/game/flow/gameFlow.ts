export type PlayGameId = "longest-sit" | "trick-combo" | "spot-sprint" | "red-light-green-light" | "paws-says";
export type PlayMode = "solo" | "duel" | "tournament";
export type PlayLocation = "together" | "remote";

// Keep the planned group flow behind one entry gate while Solo and Duel are reviewed.
export const TOURNAMENT_ENABLED = true;

// Solo capture windows exclude the three-second setup countdown.
export const SOLO_ROUND_SECONDS = 20;
export function soloTimeLimitSeconds(gameId: PlayGameId): number {
  return gameId === "paws-says" ? PREVIEW_MAX_SECONDS : SOLO_ROUND_SECONDS;
}

export type PlayGame = {
  id: PlayGameId;
  title: string;
  subtitle: string;
  description: string;
  measure: string;
  duration: string;
  steps: readonly string[];
  equipment: string;
  cues: readonly string[];
  sampleScore: string;
  scoreLabel: string;
};

// Solo captures use a shared video review with game-specific server rules.
export const PLAY_GAMES: readonly PlayGame[] = [
  {
    id: "longest-sit", title: "Longest Sit / Down", subtitle: "Hold your pose",
    description: "Sit or lie down. Stay as long as you can.",
    measure: "Longest hold", duration: `${SOLO_ROUND_SECONDS}-second challenge`,
    steps: ["Choose Sit or Down.", "Keep your dog’s whole body in view.", "Hold the pose after the cue."],
    equipment: "Phone · quiet spot",
    cues: ["Sit & stay"], sampleScore: "00:14.2", scoreLabel: "Time sitting",
  },
  {
    id: "trick-combo", title: "Random Trick Combo", subtitle: "Complete the sequence",
    description: "Three tricks. Finish in order, as fast as you can.",
    measure: "Fastest combo", duration: `${SOLO_ROUND_SECONDS}-second challenge`,
    steps: ["Pick 3 tricks: Sit, Down or Stand.", "Keep your dog’s whole body in view.", "Follow the order after Go. Pause in each pose."],
    equipment: "Phone · clear floor space",
    cues: ["Sit", "Down", "Stand"], sampleScore: "00:08.4", scoreLabel: "Combo time",
  },
  {
    id: "spot-sprint", title: "Spot Sprint", subtitle: "Stay inside your spot",
    description: "Keep all four paws on the mat.",
    measure: "Longest time in spot", duration: `${SOLO_ROUND_SECONDS}-second challenge`,
    steps: ["Mark and lock the mat’s four corners.", "Keep your dog, paws and mat in view.", "Stay on the mat after Go.", "Confirm the same mat in video review."],
    equipment: "Phone · flat mat",
    cues: ["Stay in your spot"], sampleScore: "00:13.6", scoreLabel: "Time in spot",
  },
  {
    id: "red-light-green-light", title: "Red Light, Green Light", subtitle: "Stop and go",
    description: "Go on green. Stop on red.",
    measure: "Stop & go", duration: `${SOLO_ROUND_SECONDS}-second challenge`,
    steps: ["Mark the finish mat. Start with all paws outside.", "Keep your dog, paws and mat in view.", "Stop as soon as it turns red and stay still. Go again on green to reach the mat.", "Confirm the same mat in video review."],
    equipment: "Phone · finish mat · clear path",
    cues: ["Green light: Come closer", "Red light: Stop"], sampleScore: "00:11.4", scoreLabel: "Time to finish",
  },
  {
    id: "paws-says", title: "PAWS Says", subtitle: "Follow the commands",
    description: "Follow the same cues. Most completed commands wins.",
    measure: "Most completed", duration: "5 commands",
    steps: ["Both players get the same command sequence.", "Try each command before the next one appears.", "Keep the camera rolling. AI counts completed commands after the round."],
    equipment: "Two pups, two phones, and a little room to play.",
    cues: ["Sit", "Paw", "Stand", "Spin", "Sit"], sampleScore: "4 / 5", scoreLabel: "Commands completed",
  },
];

export const SOLO_GAMES = PLAY_GAMES.filter(game => game.id !== "paws-says");
export const PREVIEW_CUE_SECONDS = 8;
export const PREVIEW_MAX_SECONDS = 120;

export function findPlayGame(id?: string): PlayGame | undefined {
  return PLAY_GAMES.find(game => game.id === id);
}

export function parsePlayMode(value?: string): PlayMode {
  return value === "duel" || value === "tournament" ? value : "solo";
}

export function parsePlayLocation(value?: string): PlayLocation {
  return value === "remote" ? "remote" : "together";
}

export function gameForMode(mode: PlayMode, id?: string): PlayGame | undefined {
  if (mode === "duel") return findPlayGame("paws-says");
  if (mode === "tournament") return findPlayGame("spot-sprint");
  const game = findPlayGame(id);
  return game?.id === "paws-says" ? undefined : game;
}

export function parsePreviewDuration(value?: string): number | null {
  if (!value || !/^\d+(\.\d+)?$/.test(value)) return null;
  const seconds = Number(value);
  return Number.isFinite(seconds) && seconds > 0 && seconds <= PREVIEW_MAX_SECONDS ? seconds : null;
}

export function formatGameTime(seconds: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  return String(Math.floor(safe / 60)).padStart(2, "0") + ":" + String(safe % 60).padStart(2, "0");
}

export const modeLabel = (mode: PlayMode) => mode === "solo" ? "Solo" : mode === "duel" ? "Duel" : "Tournament";
export const modeHome = (mode: PlayMode) => mode === "solo" ? "/game/challenge" : mode === "duel" ? "/game/duel" : "/game/tournament";
