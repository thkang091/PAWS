/** Shared, pure video-evidence contract. No native joints, network calls, or client verdicts. */
export const SOLO_VIDEO_RULES_VERSION = "solo-gemini-v1";
/** v2 changes only Red Light, Green Light: more time to stop, and leaving right on green counts. */
export const SOLO_VIDEO_RED_LIGHT_RULES_VERSION = "solo-gemini-v2";
export type SoloVideoRulesVersion = typeof SOLO_VIDEO_RULES_VERSION | typeof SOLO_VIDEO_RED_LIGHT_RULES_VERSION;
/** Other games keep v1, so their saved results and older app copies stay valid. */
export const soloVideoRulesVersion = (gameId: SoloVideoConfiguration["gameId"]): SoloVideoRulesVersion =>
  gameId === "red-light-green-light" ? SOLO_VIDEO_RED_LIGHT_RULES_VERSION : SOLO_VIDEO_RULES_VERSION;
export const SOLO_VIDEO_PROMPT_VERSION = "dog-video-v2";
export const DOG_VIDEO_EVIDENCE_VERSION = "paws-solo-video-evidence-v1";
export type SoloVideoPoint = Readonly<{ x: number; y: number }>;
export type SoloVideoPosture = "sit" | "down" | "stand" | "unknown";
export type SoloVideoConfiguration = Readonly<{ gameId: "longest-sit"; stance: "sit" | "down" }> | Readonly<{
  gameId: "trick-combo" | "spot-sprint" | "red-light-green-light";
  tricks?: readonly ("sit" | "down" | "stand")[];
  targetPolygon?: readonly SoloVideoPoint[];
  targetFrameSize?: Readonly<{ width: number; height: number }>;
}>;
export type SoloVideoContext = Readonly<{
  version: 1; recordingId: string; dogId: string; recordedAt: string; configuration: SoloVideoConfiguration;
  cueVideoMs: number; cueUncertaintyMs: number; videoDurationMs: number;
  /** User-confirmed region in an actual recorded frame, not the earlier camera preview. */
  targetReference?: Readonly<{ timestampMs: number; polygon: readonly SoloVideoPoint[]; frameWidth: number; frameHeight: number }>;
}>;
export type DogVideoSegment = Readonly<{
  startMs: number; endMs: number; dogVisible: boolean;
  /** Plausible participating dogs in the same physical play area; null if that count is uncertain. */
  dogCount: number | null; posture: SoloVideoPosture;
  bodyMotion: "stationary" | "moving" | "transitioning" | "unknown";
  cameraMotion: "still" | "moving" | "unknown";
  targetRelation: "all_paws_inside" | "all_paws_outside" | "partial" | "unknown" | "not_applicable";
  targetContinuouslyIdentified: boolean; progressTowardTarget: "yes" | "no" | "unknown";
  evidence: string; visibilityLimitations: readonly string[];
}>;
export type DogVideoEvidence = Readonly<{
  schemaVersion: typeof DOG_VIDEO_EVIDENCE_VERSION; durationMs: number; boundaryUncertaintyMs: number;
  targetDogUnambiguous: boolean; targetReferenceMatched: "yes" | "no" | "unknown" | "not_required";
  segments: readonly DogVideoSegment[];
}>;
export type SoloVideoAssessment = Readonly<{
  status: "verified" | "unclear" | "not_performed";
  scoreMs: number | null; startMs: number | null; endMs: number | null; capped: boolean;
  metric: "hold_time" | "combo_time" | "zone_hold" | "finish_time";
  reasonCode: string; reason: string; completedTricks: number; completedRedStops: number;
  timingUncertaintyMs: number;
}>;

const POSES = ["sit", "down", "stand", "unknown"] as const;
const MOTIONS = ["stationary", "moving", "transitioning", "unknown"] as const;
const CAMERAS = ["still", "moving", "unknown"] as const;
const RELATIONS = ["all_paws_inside", "all_paws_outside", "partial", "unknown", "not_applicable"] as const;
const PROGRESS = ["yes", "no", "unknown"] as const;
const MATCHES = ["yes", "no", "unknown", "not_required"] as const;
const ROUND_MS = 20000;
const MAX_VIDEO_MS = 35000;
const MIN_UNCERTAINTY_MS = 125;
const MAX_UNCERTAINTY_MS = 500;
const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const member = <T extends string>(v: unknown, values: readonly T[]): v is T => typeof v === "string" && values.includes(v as T);
const text = (v: unknown, max: number): v is string => typeof v === "string" && v.length <= max;
function check(condition: unknown, message: string): asserts condition { if (!condition) throw new Error(message); }
const size = (v: unknown): v is number => finite(v) && Number.isInteger(v) && v > 0 && v <= 16384;
const id = (v: unknown): v is string => text(v, 200) && v.trim().length > 0 && !/[\x00-\x1f]/.test(v);

function polygon(value: unknown): readonly SoloVideoPoint[] {
  check(Array.isArray(value) && value.length === 4, "A target needs four ordered corners.");
  const points = value.map(point => {
    check(object(point) && finite(point.x) && finite(point.y) && point.x >= 0 && point.x <= 1 && point.y >= 0 && point.y <= 1,
      "Target coordinates must be within the recorded image.");
    return Object.freeze({ x: point.x, y: point.y });
  });
  const turns = points.map((a, i) => {
    const b = points[(i + 1) % 4], c = points[(i + 2) % 4];
    return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  });
  const area = Math.abs(points.reduce((sum, a, i) => {
    const b = points[(i + 1) % 4]; return sum + a.x * b.y - b.x * a.y;
  }, 0)) / 2;
  check((turns.every(v => v > 0.000001) || turns.every(v => v < -0.000001)) && area >= 0.0025 &&
    points.every((a, i) => Math.hypot(a.x - points[(i + 1) % 4].x, a.y - points[(i + 1) % 4].y) >= 0.02),
  "The target must be a usable convex quadrilateral.");
  return Object.freeze(points);
}

export function parseSoloVideoContext(value: unknown): SoloVideoContext {
  check(object(value) && value.version === 1 && id(value.recordingId) && id(value.dogId), "Invalid recording identity.");
  check(text(value.recordedAt, 40) && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value.recordedAt) &&
    Number.isFinite(Date.parse(value.recordedAt)) && new Date(value.recordedAt).toISOString() === value.recordedAt, "Invalid recording date.");
  check(finite(value.cueVideoMs) && value.cueVideoMs >= 0 && value.cueVideoMs <= 10000 &&
    finite(value.cueUncertaintyMs) && value.cueUncertaintyMs >= 0 && value.cueUncertaintyMs <= 750 &&
    finite(value.videoDurationMs) && value.videoDurationMs >= value.cueVideoMs + ROUND_MS && value.videoDurationMs <= MAX_VIDEO_MS,
  "A full 20-second round with a reliable recording clock is required.");
  const input = value.configuration;
  check(object(input), "Missing game configuration.");
  let configuration: SoloVideoConfiguration;
  if (input.gameId === "longest-sit") {
    check(input.stance === "sit" || input.stance === "down", "Choose Sit or Down.");
    configuration = Object.freeze({ gameId: input.gameId, stance: input.stance });
  } else if (input.gameId === "trick-combo") {
    const tricks = input.tricks;
    check(Array.isArray(tricks) && tricks.length === 3 && tricks.every(v => member(v, POSES) && v !== "unknown") &&
      tricks.every((v, i) => i === 0 || v !== tricks[i - 1]), "Choose three ordered tricks without adjacent repeats.");
    configuration = Object.freeze({ gameId: input.gameId, tricks: Object.freeze([...tricks]) });
  } else {
    check(input.gameId === "spot-sprint" || input.gameId === "red-light-green-light", "Unsupported Solo game.");
    check(object(input.targetFrameSize) && size(input.targetFrameSize.width) && size(input.targetFrameSize.height), "Missing target frame size.");
    configuration = Object.freeze({ gameId: input.gameId, targetPolygon: polygon(input.targetPolygon),
      targetFrameSize: Object.freeze({ width: input.targetFrameSize.width, height: input.targetFrameSize.height }) });
  }
  let targetReference: SoloVideoContext["targetReference"];
  const spatial = configuration.gameId === "spot-sprint" || configuration.gameId === "red-light-green-light";
  if (spatial || value.targetReference !== undefined) {
    const reference = value.targetReference;
    check(object(reference) && finite(reference.timestampMs) && reference.timestampMs >= 0 && reference.timestampMs <= value.cueVideoMs &&
      size(reference.frameWidth) && size(reference.frameHeight), "Confirm the target in a recorded frame before the cue.");
    if (spatial && configuration.gameId !== "longest-sit") {
      const frame = configuration.targetFrameSize!;
      check(Math.abs((reference.frameWidth / reference.frameHeight) / (frame.width / frame.height) - 1) <= 0.01,
        "The confirmed target and recorded video orientation do not match.");
    }
    targetReference = Object.freeze({ timestampMs: reference.timestampMs, polygon: polygon(reference.polygon),
      frameWidth: reference.frameWidth, frameHeight: reference.frameHeight });
  }
  return Object.freeze({ version: 1, recordingId: value.recordingId, dogId: value.dogId, recordedAt: value.recordedAt,
    configuration, cueVideoMs: value.cueVideoMs, cueUncertaintyMs: value.cueUncertaintyMs, videoDurationMs: value.videoDurationMs,
    ...(targetReference ? { targetReference } : {}) });
}

export function parseDogVideoEvidence(value: unknown, rawContext: SoloVideoContext): DogVideoEvidence {
  const context = parseSoloVideoContext(rawContext);
  check(object(value) && value.schemaVersion === DOG_VIDEO_EVIDENCE_VERSION && finite(value.durationMs) &&
    Math.abs(value.durationMs - context.videoDurationMs) <= 1 && finite(value.boundaryUncertaintyMs) &&
    value.boundaryUncertaintyMs >= 0 && value.boundaryUncertaintyMs <= MAX_VIDEO_MS && typeof value.targetDogUnambiguous === "boolean" &&
    member(value.targetReferenceMatched, MATCHES), "Invalid video evidence metadata.");
  check(Array.isArray(value.segments) && value.segments.length > 0 && value.segments.length <= 512, "Invalid evidence segment count.");
  const inputSegments = value.segments;
  let previousEnd = 0;
  const segments = inputSegments.map((segment, index): DogVideoSegment => {
    check(object(segment) && finite(segment.startMs) && finite(segment.endMs) && Math.abs(segment.startMs - previousEnd) <= 1 &&
      segment.startMs >= 0 && segment.endMs > segment.startMs && segment.endMs <= context.videoDurationMs + 1,
    "Evidence intervals must be ordered, contiguous and within the video.");
    const startMs = previousEnd;
    const endMs = index === inputSegments.length - 1 && Math.abs(segment.endMs - context.videoDurationMs) <= 1
      ? context.videoDurationMs : segment.endMs;
    check(endMs > startMs && typeof segment.dogVisible === "boolean" &&
      (segment.dogCount === null || finite(segment.dogCount) && Number.isInteger(segment.dogCount) && segment.dogCount >= 0 && segment.dogCount <= 20) &&
      member(segment.posture, POSES) && member(segment.bodyMotion, MOTIONS) && member(segment.cameraMotion, CAMERAS) &&
      member(segment.targetRelation, RELATIONS) && typeof segment.targetContinuouslyIdentified === "boolean" &&
      member(segment.progressTowardTarget, PROGRESS) && text(segment.evidence, 2000) &&
      Array.isArray(segment.visibilityLimitations) && segment.visibilityLimitations.length <= 20 && segment.visibilityLimitations.every(v => text(v, 500)),
    "Invalid visual observation fields.");
    previousEnd = endMs;
    return Object.freeze({ startMs, endMs, dogVisible: segment.dogVisible, dogCount: typeof segment.dogCount === "number" ? segment.dogCount : null,
      posture: segment.posture, bodyMotion: segment.bodyMotion, cameraMotion: segment.cameraMotion,
      targetRelation: segment.targetRelation, targetContinuouslyIdentified: segment.targetContinuouslyIdentified,
      progressTowardTarget: segment.progressTowardTarget, evidence: segment.evidence,
      visibilityLimitations: Object.freeze([...segment.visibilityLimitations]) });
  });
  check(previousEnd === context.videoDurationMs, "Evidence must cover the full recorded video.");
  return Object.freeze({ schemaVersion: DOG_VIDEO_EVIDENCE_VERSION, durationMs: context.videoDurationMs,
    boundaryUncertaintyMs: value.boundaryUncertaintyMs, targetDogUnambiguous: value.targetDogUnambiguous,
    targetReferenceMatched: value.targetReferenceMatched, segments: Object.freeze(segments) });
}

const enumSchema = (values: readonly string[]) => ({ type: "string", enum: values });
const responseProperties = {
  schemaVersion: { type: "string", enum: [DOG_VIDEO_EVIDENCE_VERSION] }, durationMs: { type: "number" },
  boundaryUncertaintyMs: { type: "number" },
  targetDogUnambiguous: { type: "boolean", description: "Whether the same single participating dog remains visually identifiable without a possible identity swap. Never choose a replacement merely because it is larger or closer. Independent of posture visibility and the total number of distant background animals." },
  targetReferenceMatched: enumSchema(MATCHES),
  // Array bounds remain enforced by parseDogVideoEvidence; provider grammar expansion
  // for 512 complex items can exceed Gemini's structured-output state budget.
  segments: { type: "array", items: { type: "object", additionalProperties: false,
    properties: { startMs: { type: "number" }, endMs: { type: "number" },
      dogVisible: { type: "boolean", description: "Whether the same participating dog is visible in this interval, not whether any dog is visible somewhere in the scene." },
      dogCount: { type: ["integer", "null"], description: "Count plausible participating dogs in the same physical foreground play area: 0 none, 1 one unambiguous candidate, 2 or more competing candidates, null if the count or foreground identity is uncertain. This is not the total count of animals across the whole scene. Exclude distant background animals only when visibly separate from the play area and unable to be confused with the participating dog. Do not ignore another dog entering the play area or exclude a plausible competitor just because it is smaller or farther away." },
      posture: enumSchema(POSES), bodyMotion: enumSchema(MOTIONS), cameraMotion: enumSchema(CAMERAS),
      targetRelation: enumSchema(RELATIONS), targetContinuouslyIdentified: { type: "boolean" }, progressTowardTarget: enumSchema(PROGRESS),
      evidence: { type: "string" }, visibilityLimitations: { type: "array", items: { type: "string" } } },
    required: ["startMs", "endMs", "dogVisible", "dogCount", "posture", "bodyMotion", "cameraMotion", "targetRelation",
      "targetContinuouslyIdentified", "progressTowardTarget", "evidence", "visibilityLimitations"] } },
};
export const DOG_VIDEO_RESPONSE_SCHEMA = Object.freeze({ type: "object", additionalProperties: false,
  properties: responseProperties, required: Object.keys(responseProperties) });

type Run = { key: string; start: number; end: number; safeStart: number; safeEnd: number };
const visible = (segment: DogVideoSegment) => segment.dogVisible && segment.dogCount === 1;
function runs(evidence: DogVideoEvidence, context: SoloVideoContext, key: (segment: DogVideoSegment) => string, uncertainty: number): Run[] {
  const raw: { key: string; start: number; end: number }[] = [];
  for (const segment of evidence.segments) {
    const value = key(segment), last = raw[raw.length - 1];
    if (last?.key === value && last.end === segment.startMs) last.end = segment.endMs;
    else raw.push({ key: value, start: segment.startMs, end: segment.endMs });
  }
  const gate = context.cueVideoMs + context.cueUncertaintyMs, end = context.cueVideoMs + ROUND_MS;
  return raw.filter(run => run.end > gate && run.start < end).map(run => ({ key: run.key,
    start: Math.max(gate, run.start), end: Math.min(end, run.end),
    safeStart: Math.max(gate, run.start + (run.start > 0 ? uncertainty : 0)),
    safeEnd: Math.min(end, run.end - (run.end < evidence.durationMs ? uncertainty : 0)) }));
}
const span = (run: Run) => Math.max(0, run.safeEnd - run.safeStart);
const overlap = (start: number, end: number, otherStart: number, otherEnd: number) => Math.max(start, otherStart) < Math.min(end, otherEnd);
function covered(values: readonly Run[], key: string, start: number, end: number): boolean {
  let until = start;
  for (const run of values) {
    if (run.key !== key || run.safeEnd <= until || run.safeStart > until) continue;
    until = Math.max(until, run.safeEnd);
    if (until >= end) return true;
  }
  return end <= start;
}

/** A round good enough to earn gold: half the round held, or the whole course finished. The amount is decided in SQL. */
export function soloRoundEarnsGold(assessment: SoloVideoAssessment): boolean {
  if (assessment.status !== "verified" || assessment.scoreMs === null) return false;
  if (assessment.metric === "combo_time") return assessment.completedTricks === 3;
  if (assessment.metric === "finish_time") return assessment.completedRedStops >= 1;
  return assessment.scoreMs >= ROUND_MS / 2;
}

/** The server derives every score from parsed visual intervals; no model verdict is accepted. */
export function evaluateSoloVideo(rawContext: SoloVideoContext, rawEvidence: DogVideoEvidence,
  rulesVersion: SoloVideoRulesVersion = soloVideoRulesVersion(rawContext.configuration.gameId)): SoloVideoAssessment {
  const context = parseSoloVideoContext(rawContext), evidence = parseDogVideoEvidence(rawEvidence, context);
  const config = context.configuration, game = config.gameId;
  const metric = game === "longest-sit" ? "hold_time" : game === "trick-combo" ? "combo_time" : game === "spot-sprint" ? "zone_hold" : "finish_time";
  const uncertainty = Math.max(MIN_UNCERTAINTY_MS, evidence.boundaryUncertaintyMs);
  const gate = context.cueVideoMs + context.cueUncertaintyMs, roundEnd = context.cueVideoMs + ROUND_MS;
  let completedTricks = 0, completedRedStops = 0;
  const result = (status: SoloVideoAssessment["status"], reasonCode: string, reason: string,
    startMs: number | null = null, endMs: number | null = null, capped = false): SoloVideoAssessment => Object.freeze({
    status, scoreMs: status === "verified" && startMs !== null && endMs !== null ? Math.floor(endMs - startMs) : null,
    startMs, endMs, capped, metric, reasonCode, reason, completedTricks, completedRedStops,
    timingUncertaintyMs: uncertainty + context.cueUncertaintyMs,
  });
  if (uncertainty > MAX_UNCERTAINTY_MS) return result("unclear", "timing_uncertain", "The video could not establish sufficiently precise action boundaries.");
  if (!evidence.targetDogUnambiguous || evidence.segments.some(s => s.endMs > gate && s.startMs < roundEnd && s.dogCount !== null && s.dogCount > 1)) {
    return result("unclear", "dog_identity_unclear", "The round did not consistently identify one dog.");
  }
  if ((game === "spot-sprint" || game === "red-light-green-light") && evidence.targetReferenceMatched !== "yes") {
    return result("unclear", "target_not_matched", "The confirmed physical target could not be matched throughout the relevant video.");
  }

  if (config.gameId === "longest-sit") {
    const timeline = runs(evidence, context, s => !visible(s) ? "unobservable" : s.posture === "unknown" ? "unknown" :
      s.posture !== config.stance ? s.posture : s.bodyMotion === "stationary" ? "target" : s.bodyMotion === "unknown" ? "unknown_motion" : "moving", uncertainty);
    let uncertain = false;
    for (let i = 0; i < timeline.length; i++) {
      const hold = timeline[i];
      if (hold.key !== "target" || span(hold) < 600) {
        if (["unknown", "unobservable", "unknown_motion", "target"].includes(hold.key)) uncertain = true;
        continue;
      }
      const next = timeline[i + 1];
      if (!next) return result("verified", "cap_reached", "Minimum uninterrupted stationary hold observed to the round limit.", hold.safeStart, hold.safeEnd, true);
      if (next.key === "moving") return result("unclear", "movement_observed", "The dog's body moved during the apparent hold.");
      if (next.key === "unobservable" || next.key === "unknown_motion") return result("unclear", "visibility_lost", "Body visibility or movement could not be checked after the hold began.");
      let changed = next;
      if (next.key === "unknown") {
        const after = timeline[i + 2];
        if (!after || after.key === "target" || next.end - next.start > 500) {
          return result("verified", "visibility_lost", "Only the continuous visible hold was counted; uncertain time was excluded.", hold.safeStart, hold.safeEnd, true);
        }
        changed = after;
      }
      if (member(changed.key, POSES) && changed.key !== "unknown" && changed.key !== config.stance && span(changed) >= 300) {
        return result("verified", "posture_break", "A stationary hold followed by a sustained posture change was observed.", hold.safeStart, hold.safeEnd);
      }
      return result("unclear", "short_break", "The end of the first hold could not be confirmed reliably.");
    }
    return result(uncertain ? "unclear" : "not_performed", "no_confirmed_pose", "No sufficiently clear stationary hold of the selected posture was confirmed.");
  }

  if (game === "trick-combo") {
    const sequence = config.tricks!;
    const timeline = runs(evidence, context, s => visible(s) ? s.posture : "unknown", uncertainty);
    let uncertain = false;
    for (const run of timeline) {
      if (run.key === "unknown") {
        uncertain = true;
        if (run.end - run.start > 600) return result("unclear", "unclear_pose", "A long ambiguous interval interrupted the selected sequence.");
        continue;
      }
      if (span(run) < 400) { if (run.key === sequence[completedTricks]) uncertain = true; continue; }
      if (run.key === sequence[completedTricks]) {
        completedTricks++;
        if (completedTricks === 3) return result("verified", "combo_completed", "All three selected tricks were visibly held in order.", context.cueVideoMs, run.safeStart + 400);
      } else if (completedTricks > 0 && run.key !== sequence[completedTricks - 1]) {
        return result("not_performed", "wrong_order", "A different sustained trick appeared before the next selected trick.");
      }
    }
    return result(uncertain ? "unclear" : "not_performed", "combo_incomplete", "The complete selected sequence was not confirmed.");
  }

  const identifiable = (s: DogVideoSegment) => visible(s) && s.targetContinuouslyIdentified;
  if (game === "spot-sprint") {
    const timeline = runs(evidence, context, s => !identifiable(s) ? "unknown" : s.targetRelation === "all_paws_inside" ? "inside" :
      s.targetRelation === "partial" || s.targetRelation === "all_paws_outside" ? "outside" : "unknown", uncertainty);
    const eligible = timeline.filter(run => run.key === "inside" && span(run) >= 400).sort((a, b) => span(b) - span(a) || a.start - b.start);
    if (eligible.length) return result("verified", "zone_observed", "Longest continuous observed interval with all four paws inside the same target.", eligible[0].safeStart, eligible[0].safeEnd, true);
    return result(timeline.some(run => run.key === "unknown" || run.key === "inside") ? "unclear" : "not_performed", "zone_not_observed",
      "No sufficiently clear continuous interval with all four paws inside the target was confirmed.");
  }

  const identity = runs(evidence, context, s => identifiable(s) ? "known" : "unknown", uncertainty);
  const relations = runs(evidence, context, s => identifiable(s) ? s.targetRelation : "unknown", uncertainty);
  const initial = relations.find(run => run.safeStart <= gate && run.safeEnd > gate);
  if (!initial || initial.key === "unknown" || initial.key === "not_applicable") return result("unclear", "unclear_start", "All four starting paw positions relative to the finish could not be confirmed.");
  if (initial.key !== "all_paws_outside") return result("not_performed", "started_in_finish", "Begin with all four paws outside the finish area.");
  const motion = runs(evidence, context, s => !identifiable(s) ? "unknown" : s.bodyMotion === "stationary" ? "stationary" :
    s.bodyMotion === "moving" || s.bodyMotion === "transitioning" ? "moving" : "unknown", uncertainty);
  const finishes = runs(evidence, context, s => identifiable(s) && s.targetRelation === "all_paws_inside" && s.progressTowardTarget === "yes" ? "finish" : "other", uncertainty);
  const original = rulesVersion === SOLO_VIDEO_RULES_VERSION;
  const stopGraceMs = original ? 400 : 1000;
  const inspectBefore = (until: number): SoloVideoAssessment | null => {
    completedRedStops = 0;
    if (!covered(identity, "known", gate, until)) return result("unclear", "unclear_pose", "The same dog and target were not continuously identifiable before the finish.");
    for (let cycle = 0; cycle < 4; cycle++) {
      const possibleStart = context.cueVideoMs + cycle * 5000 + 3000 + stopGraceMs;
      const possibleEnd = context.cueVideoMs + (cycle + 1) * 5000 + context.cueUncertaintyMs;
      if (possibleStart >= until) break;
      const redEnd = context.cueVideoMs + (cycle + 1) * 5000;
      // Leaving exactly on green looks early by up to the observation margin.
      const checkedEnd = Math.min(original ? possibleEnd : redEnd - uncertainty, until);
      const certainStart = possibleStart + context.cueUncertaintyMs;
      const certainEnd = Math.min(original ? redEnd : redEnd - uncertainty, until);
      if (motion.some(run => run.key === "moving" && overlap(run.safeStart, run.safeEnd, certainStart, certainEnd))) {
        return result("not_performed", "moved_on_red", "The dog's body moved during a definitely red interval after the reaction grace period.");
      }
      if (motion.some(run => run.key === "moving" && overlap(run.start - uncertainty, run.end + uncertainty, possibleStart, checkedEnd))) {
        return result("unclear", "light_timing_uncertain", "Movement overlaps an uncertain light-change boundary.");
      }
      if (!covered(motion, "stationary", possibleStart, checkedEnd)) return result("unclear", "red_stop_unclear", "The complete possible red-light stop was not continuously clear.");
      if (possibleEnd <= until) completedRedStops++;
    }
    return null;
  };
  const candidates: { start: number; end: number }[] = [];
  for (const run of finishes) {
    if (run.key !== "finish") continue;
    for (let cycle = 1; cycle < 4; cycle++) {
      const start = Math.max(run.safeStart, context.cueVideoMs + cycle * 5000 + context.cueUncertaintyMs);
      const end = Math.min(run.safeEnd, context.cueVideoMs + cycle * 5000 + 3000, roundEnd);
      if (end - start >= 400) candidates.push({ start, end: start + 400 });
    }
  }
  candidates.sort((a, b) => a.end - b.end);
  for (const candidate of candidates) {
    const error = inspectBefore(candidate.end);
    if (error) return error;
    const observedGreenMovement = motion.some(run => run.key === "moving" && Array.from({ length: 4 }, (_, cycle) => {
      const start = Math.max(gate, context.cueVideoMs + cycle * 5000 + context.cueUncertaintyMs);
      const end = Math.min(candidate.end, context.cueVideoMs + cycle * 5000 + 3000);
      return overlap(run.safeStart, run.safeEnd, start, end);
    }).some(Boolean));
    if (!observedGreenMovement) return result("unclear", "progress_unclear", "The reported finish was not supported by visible dog movement on green.");
    if (completedRedStops >= 1) return result("verified", "green_finish", "Started outside, completed a red stop, and visibly reached the finish on green.", context.cueVideoMs, candidate.end);
  }
  const error = inspectBefore(roundEnd);
  if (error) return error;
  const uncertainFinish = evidence.segments.some(s => s.endMs > gate && s.startMs < roundEnd &&
    (s.targetRelation === "unknown" || s.targetRelation === "not_applicable" || s.targetRelation === "all_paws_inside" && s.progressTowardTarget === "unknown"));
  return result(uncertainFinish ? "unclear" : "not_performed", completedRedStops ? "finish_not_reached" : "red_stop_not_completed",
    completedRedStops ? "No sufficiently clear green-light finish with real progress was confirmed." : "A complete red-light stop was not confirmed before finishing.");
}
