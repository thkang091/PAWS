/** Coordinates are normalized to the upright source image, with a top-left
 * origin. Distances and angles must account for frameWidth / frameHeight.
 * These are observed anatomical joints, not the legacy training-pose proxies. */
export const DOG_JOINT_NAMES = [
  "nose", "neck", "leftEye", "rightEye",
  "leftFrontElbow", "rightFrontElbow", "leftFrontKnee", "rightFrontKnee",
  "leftFrontPaw", "rightFrontPaw", "leftBackElbow", "rightBackElbow",
  "leftBackKnee", "rightBackKnee", "leftBackPaw", "rightBackPaw",
  "tailTop", "tailMiddle", "tailBottom",
] as const;

export type DogJointName = typeof DOG_JOINT_NAMES[number];
export type DogKeypoint = { x: number; y: number; confidence: number };
export type DogPoseFrame = {
  /** Presentation/capture timestamp in milliseconds, never inference arrival time. */
  timestampMs: number;
  frameWidth: number;
  frameHeight: number;
  animalCount: number;
  /** Adapters emit only DOG_JOINT_NAMES. Missing joints remain missing. */
  keypoints: Record<string, DogKeypoint>;
  state: "pose" | "unknown";
};

export const DOG_POSE_SCHEMA = "paws-dog-anatomy-v1";
export const APPLE_VISION_POSE_SOURCE = "apple-vision-animal-pose-v1";
export const DEFAULT_DOG_POSE_SOURCE = APPLE_VISION_POSE_SOURCE;
/** Add a source only alongside an explicit, tested anatomical adapter. */
export type DogPoseSource = typeof APPLE_VISION_POSE_SOURCE;

export type AppleVisionPoseAnalysis = {
  version: 1;
  source: typeof APPLE_VISION_POSE_SOURCE;
  durationMs: number;
  sampleIntervalMs: number;
  frames: DogPoseFrame[];
};

export type DogPoseAnalysis = AppleVisionPoseAnalysis & {
  schema: typeof DOG_POSE_SCHEMA;
  sourceVersion: 1;
};

/** Compatibility for already captured native video evidence. */
export type DogPoseInput = AppleVisionPoseAnalysis | DogPoseAnalysis;
export type DogPoseVideoOptions = { videoUri: string; targetFps?: number };

/** A provider supplies observations. Game rules alone issue scores/results. */
export interface DogPoseProvider {
  readonly id: DogPoseSource;
  isAvailable(): Promise<boolean>;
  normalizeLiveFrame(input: unknown): DogPoseFrame | null;
  extractFromVideo(options: DogPoseVideoOptions): Promise<DogPoseAnalysis>;
}
