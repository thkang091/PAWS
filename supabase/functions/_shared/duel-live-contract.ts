/** Shared wire contract. Model observations never grant client score authority. */
export const DUEL_LIVE_RULES_VERSION = "duel-live-v1" as const;
export const DUEL_LIVE_GAMES = ["one-more", "just-right", "pawrange"] as const;
export type DuelLiveGame = typeof DUEL_LIVE_GAMES[number];
export type DuelLivePose = "sit" | "down" | "stand";
export type DuelLiveMode = "dev" | "ai";
export type DuelLivePhase = "preparing" | "countdown" | "playing" | "verifying" | "inconclusive" | "interrupted" | "complete";
export type DuelLivePlayer = {
  userId: string; dogId: string; name: string; slot: 1 | 2;
  ready: boolean; choice: DuelLivePose | null; score: number; completedTurns: number;
};
export type DuelLiveEvidence = {
  capturedAtMs: number; uncertaintyMs: number; frameId: string;
  model: string | null; promptVersion: string | null; limitations: string[];
};
export type DuelLiveRecord = {
  id: string; turnId: string; verificationId: string | null; userId: string;
  kind: "sequence" | "timing" | "object" | "skip";
  status: "valid" | "failed" | "inconclusive" | "skipped";
  source: DuelLiveMode; round: number; set: number; at: number;
  sequenceLength: number | null; lowerMs: number | null; upperMs: number | null;
  objectDescription: string | null; sizeLower: number | null; sizeUpper: number | null;
  imagePath: string | null;
  evidence: DuelLiveEvidence | null;
};
export type DuelLiveSnapshot = {
  roomId: string; launchId: string; matchId: string; turnId: string; revision: number;
  gameId: DuelLiveGame; mode: DuelLiveMode; rulesVersion: typeof DUEL_LIVE_RULES_VERSION;
  phase: DuelLivePhase; hostUserId: string; activeUserId: string; nextUserId: string | null;
  players: DuelLivePlayer[]; initialReady: boolean;
  turnNumber: number; roundNumber: number; roundCount: number; setNumber: number; setCount: number;
  startsAt: number | null; endsAt: number | null; serverNow: number;
  config: { sequence: DuelLivePose[]; stance: "sit" | "down"; targetSeconds: number | null; maxChainLength: number };
  progress: { index: number; total: number; observedPose: DuelLivePose | null; status: "waiting" | "observing" | "unclear"; message: string | null };
  verificationId: string | null; records: DuelLiveRecord[]; lastResult: DuelLiveRecord | null;
  result: { winnerIds: string[]; reason: "complete" | "tie" | "unresolved" } | null;
};
export type DuelLiveFrame = {
  /** Gateway-issued epoch, frame sequence and capture time mapped to server milliseconds. */
  epoch: string; seq: number; capturedAtMs: number; uncertaintyMs: number;
  frameId: string; imagePath?: string | null;
  /** Set only by the trusted gateway, never copied from client frame messages. */
  model?: string | null; promptVersion?: string | null;
};
export type DuelLiveObservation = {
  visibility: "clear" | "obscured" | "out_of_frame" | "ambiguous_dog";
  posture: DuelLivePose | "transition" | "unknown";
  mouthRelation?: "held_in_mouth" | "near_mouth_only" | "not_held" | "occluded" | "unknown";
  humanSupport?: "observed" | "not_observed" | "uncertain";
  objectDescription?: string | null;
  /** Coarse absolute object-size candidate bands 1..4, not pixels, dog-relative ratio or cm. */
  sizeLower?: number | null; sizeUpper?: number | null;
  sizeBasis?: "object_absolute_estimate" | null;
  limitations?: string[];
};
export type DuelLiveCommand =
  | { action: "get" }
  | { action: "configure"; stance: "sit" | "down" }
  | { action: "prepare"; choice?: DuelLivePose }
  | { action: "cancel" }
  | { action: "verify"; requestId: string }
  | { action: "retry" }
  | { action: "skip" }
  | { action: "interrupt" }
  | { action: "dev_observation"; observation: DuelLiveObservation; capturedAtMs?: number };
export type DuelLiveSeed = {
  roomId: string; launchId: string; gameId: DuelLiveGame; hostUserId: string;
  players: Pick<DuelLivePlayer, "userId" | "dogId" | "name" | "slot">[];
};
export type DuelLiveEnvironment = { now: number; id: () => string; randomInt: (maxExclusive: number) => number };
/** Server-only evidence and hidden future targets. Never return this object directly to a client. */
export type DuelLiveState = DuelLiveSnapshot & {
  internal: {
    targets: number[]; chain: DuelLivePose[]; firstSlot: 1 | 2;
    initialAcknowledged: string[]; preparedAt: Record<string, number>;
    retryCount: number; epoch: string | null; lastSeq: number;
    seenFrames: string[]; candidatePose: DuelLivePose | null; candidateCount: number;
    previousFrame: { posture: DuelLivePose | "transition" | "unknown"; capturedAtMs: number; uncertaintyMs: number } | null;
    holdStart: { low: number; high: number } | null;
    holdEnd: { low: number; high: number } | null;
    releaseCount: number; lastTargetAt: number | null; lastTargetUncertainty: number;
    /** Optional: matches saved before these rules existed do not have them. */
    startPose?: DuelLivePose | null; baselineSeen?: boolean; photoGapMs?: number; timingGaps?: Record<string, number>;
    requestIds: string[]; verificationStartedAt: number | null;
    issuedAt: number; outcomePending: boolean;
  };
};
