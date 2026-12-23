import {
  evaluateSoloVideo, parseDogVideoEvidence, parseSoloVideoContext,
  SOLO_VIDEO_PROMPT_VERSION, SOLO_VIDEO_RULES_VERSION, soloVideoRulesVersion,
  type DogVideoEvidence, type SoloVideoAssessment, type SoloVideoContext, type SoloVideoRulesVersion,
} from "./video";

export type SoloVideoVerification = Readonly<{
  version: 1;
  provider: "gemini";
  model: "gemini-4-hydrogen";
  promptVersion: "dog-video-v1" | typeof SOLO_VIDEO_PROMPT_VERSION;
  rulesVersion: SoloVideoRulesVersion;
  requestId: string;
  userId: string;
  dogId: string;
  recordingId: string;
  context: SoloVideoContext;
  videoSha256: string;
  assessedAt: string;
  latencyMs: number;
  evidence: DogVideoEvidence;
  assessment: SoloVideoAssessment;
  /** What the server moved for a round entered with silver: the fee taken and the gold paid. Missing on free rounds. */
  silver?: number;
  gold?: number;
}>;

const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const text = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length <= 200;
const genuineResponses = new WeakSet<object>();

/** Stable comparisons bind results to exact settings, cue timing and target reference. */
export function canonicalVideoValue(value: unknown): string {
  if (value === undefined) return "undefined";
  if (Array.isArray(value)) return `[${value.map(canonicalVideoValue).join(",")}]`;
  if (object(value)) return `{${Object.keys(value).filter(k => value[k] !== undefined).sort()
    .map(k => `${JSON.stringify(k)}:${canonicalVideoValue(value[k])}`).join(",")}}`;
  return JSON.stringify(value);
}

function freeze<T>(value: T): T {
  if (value && typeof value === "object") {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
}

/** Also used to read historical local receipts; it never grants new save authority. */
export function parseSoloVideoReceipt(value: unknown): SoloVideoVerification {
  if (!object(value) || value.version !== 1 || value.provider !== "gemini" || value.model !== "gemini-4-hydrogen" ||
    (value.promptVersion !== "dog-video-v1" && value.promptVersion !== SOLO_VIDEO_PROMPT_VERSION) ||
    !text(value.requestId) || !text(value.userId) || !text(value.dogId) || !text(value.recordingId) ||
    typeof value.videoSha256 !== "string" || !/^[a-f0-9]{64}$/.test(value.videoSha256) ||
    typeof value.assessedAt !== "string" || !/^\d{4}-\d{2}-\d{2}T/.test(value.assessedAt) || !Number.isFinite(Date.parse(value.assessedAt)) ||
    typeof value.latencyMs !== "number" || !Number.isFinite(value.latencyMs) || value.latencyMs < 0 || value.latencyMs > 150_000) {
    throw new Error("The video verification response was incomplete. No score was saved.");
  }
  const context = parseSoloVideoContext(value.context);
  // A result is always re-checked by the rules it was scored with.
  const rulesVersion = value.rulesVersion === SOLO_VIDEO_RULES_VERSION ? SOLO_VIDEO_RULES_VERSION : soloVideoRulesVersion(context.configuration.gameId);
  if (value.rulesVersion !== rulesVersion) throw new Error("The video verification response was incomplete. No score was saved.");
  if (value.recordingId !== context.recordingId || value.dogId !== context.dogId) throw new Error("The checked recording did not match.");
  const evidence = parseDogVideoEvidence(value.evidence, context);
  const assessment = evaluateSoloVideo(context, evidence, rulesVersion);
  if (canonicalVideoValue(assessment) !== canonicalVideoValue(value.assessment)) {
    throw new Error("The video assessment did not match its evidence. No score was saved.");
  }
  const coins = (amount: unknown) => typeof amount === "number" && Number.isInteger(amount) && amount > 0 ? amount : 0;
  const silver = coins(value.silver), gold = coins(value.gold);
  return freeze({ version: 1, provider: "gemini", model: "gemini-4-hydrogen", promptVersion: value.promptVersion,
    rulesVersion, requestId: value.requestId, userId: value.userId, dogId: value.dogId,
    recordingId: value.recordingId, context, videoSha256: value.videoSha256, assessedAt: value.assessedAt,
    latencyMs: value.latencyMs, evidence, assessment, ...(silver ? { silver } : {}), ...(gold ? { gold } : {}) });
}

/** Call only with the response from the authenticated verification transport. */
export function acceptSoloVideoResponse(value: unknown, expected: { userId: string; context: SoloVideoContext }): SoloVideoVerification {
  const receipt = parseSoloVideoReceipt(value);
  if (receipt.promptVersion !== SOLO_VIDEO_PROMPT_VERSION) {
    throw new Error("The video service used an older check. Try verification again before saving.");
  }
  if (receipt.userId !== expected.userId || canonicalVideoValue(receipt.context) !== canonicalVideoValue(expected.context)) {
    throw new Error("The video check belongs to different round settings or an account. No record was saved.");
  }
  genuineResponses.add(receipt);
  return receipt;
}

export function isAuthenticatedSoloVideoResponse(value: unknown): value is SoloVideoVerification {
  return object(value) && genuineResponses.has(value);
}
