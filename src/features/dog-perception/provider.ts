import {
  APPLE_VISION_POSE_SOURCE, DOG_JOINT_NAMES, DOG_POSE_SCHEMA,
  type DogKeypoint, type DogPoseAnalysis, type DogPoseFrame, type DogPoseProvider,
  type DogPoseVideoOptions, type DogPoseSource,
} from "./types";

export { APPLE_VISION_POSE_SOURCE, DEFAULT_DOG_POSE_SOURCE, DOG_POSE_SCHEMA } from "./types";

const object = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);
const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const unit = (value: unknown): value is number => finite(value) && value >= 0 && value <= 1;
const jointNames = new Set<string>(DOG_JOINT_NAMES);

/** Central source allowlist. Adding a provider also requires a normalization
 * branch here and a matching anatomical/provenance regression suite. */
export function isSupportedDogPoseSource(value: unknown): value is DogPoseSource {
  return value === APPLE_VISION_POSE_SOURCE;
}

/** The same adapter handles live events and stored-video samples. It never
 * guesses missing joints, remaps training proxies, or changes the image axes.
 * Native decode failures can carry zero-size unknown frames; retain those so
 * the game can see the evidence gap instead of interpolating through it. */
export function normalizeAppleVisionFrame(input: unknown): DogPoseFrame | null {
  if (!object(input) || (input.state !== "pose" && input.state !== "unknown") ||
      !finite(input.timestampMs) || input.timestampMs < 0 ||
      !finite(input.frameWidth) || !finite(input.frameHeight) ||
      !Number.isInteger(input.frameWidth) || !Number.isInteger(input.frameHeight) ||
      input.frameWidth < 0 || input.frameHeight < 0 ||
      (input.state === "pose" && (input.frameWidth === 0 || input.frameHeight === 0)) ||
      !finite(input.animalCount) || !Number.isInteger(input.animalCount) || input.animalCount < 0 ||
      !object(input.keypoints)) return null;
  const keypoints: Record<string, DogKeypoint> = {};
  for (const [name, value] of Object.entries(input.keypoints)) {
    if (!jointNames.has(name)) return null;
    // A corrupt/undetected joint is missing evidence, not a reason to throw
    // away the entire clip. Each consumer still requires its own landmarks.
    if (!object(value) || !unit(value.x) || !unit(value.y) || !unit(value.confidence)) continue;
    keypoints[name] = Object.freeze({ x: value.x, y: value.y, confidence: value.confidence });
  }
  return Object.freeze({ timestampMs: input.timestampMs, frameWidth: input.frameWidth, frameHeight: input.frameHeight,
    animalCount: input.animalCount, state: input.state, keypoints: Object.freeze(keypoints) });
}

/** Accept the documented native payload or our canonical representation of
 * that same provider. A schema tag alone never authorizes an arbitrary model.
 * Timeline order, cadence and game-window coverage remain verifier concerns. */
export function normalizeDogPoseAnalysis(input: unknown): DogPoseAnalysis | null {
  if (!object(input) || input.version !== 1 || !isSupportedDogPoseSource(input.source) ||
      input.experimental !== undefined || input.preprocessingVersion !== undefined ||
      (input.schema !== undefined && input.schema !== DOG_POSE_SCHEMA) ||
      (input.schema !== undefined && input.sourceVersion !== 1) ||
      (input.sourceVersion !== undefined && input.sourceVersion !== 1) ||
      !finite(input.durationMs) || input.durationMs <= 0 ||
      !finite(input.sampleIntervalMs) || input.sampleIntervalMs <= 0 || !Array.isArray(input.frames)) return null;
  const frames: DogPoseFrame[] = [];
  for (const inputFrame of input.frames) {
    const frame = normalizeAppleVisionFrame(inputFrame);
    if (!frame) return null;
    frames.push(frame);
  }
  Object.freeze(frames);
  return Object.freeze({ schema: DOG_POSE_SCHEMA, version: 1, source: APPLE_VISION_POSE_SOURCE,
    sourceVersion: 1, durationMs: input.durationMs, sampleIntervalMs: input.sampleIntervalMs, frames });
}

export interface AppleVisionDogPoseBridge {
  isHoldAvailable(): Promise<boolean>;
  extractHoldFromVideo(options: DogPoseVideoOptions): Promise<unknown>;
}

/** Dependency injection keeps native loading out of the reusable perception
 * code. Additional providers need their own explicit source/schema adapter. */
export function createAppleVisionDogPoseProvider(bridge: AppleVisionDogPoseBridge): DogPoseProvider {
  return Object.freeze({
    id: APPLE_VISION_POSE_SOURCE,
    normalizeLiveFrame: normalizeAppleVisionFrame,
    async isAvailable() {
      try { return await bridge.isHoldAvailable() === true; }
      catch { return false; }
    },
    async extractFromVideo(options: DogPoseVideoOptions) {
      const analysis = normalizeDogPoseAnalysis(await bridge.extractHoldFromVideo(options));
      if (!analysis) throw new Error("The native video check returned unsupported dog-pose evidence.");
      return analysis;
    },
  });
}
