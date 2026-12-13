import type { PoseSequencePayload } from "@/types/onDevicePose";
import type { TargetPoint, TargetSize, TargetScanResult } from "@/features/game/flow/soloTargetGeometry";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let NativeModule: Record<string, (...args: any[]) => Promise<unknown>> | null = null;

try {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { requireNativeModule } = require("expo-modules-core") as {
    requireNativeModule: (name: string) => Record<string, (...args: unknown[]) => Promise<unknown>>;
  };
  NativeModule = requireNativeModule("PawsPose");
} catch {
  NativeModule = null;
}

export type ExtractFromVideoOptions = {
  videoUri: string;
  verificationId: string;
  activityId: string;
  targetFps?: number;
  minFrameConfidence?: number;
};

/** Compatibility aliases. Anatomical observations belong to the shared domain. */
import type { AppleVisionPoseAnalysis as HoldPoseAnalysis } from "../../src/features/dog-perception/types";
export type { DogPoseFrame as HoldPoseFrame, AppleVisionPoseAnalysis as HoldPoseAnalysis } from "../../src/features/dog-perception/types";

export const PawsPoseModule = {
  async isTargetScanAvailable(): Promise<boolean> {
    if (!NativeModule || typeof NativeModule.isTargetScanSupported !== "function") return false;
    try { return (await NativeModule.isTargetScanSupported()) === true; }
    catch { return false; }
  },

  async detectTargetFromVideo(options: { videoUri: string; tap: TargetPoint; viewport: TargetSize; mirrored?: boolean }): Promise<TargetScanResult> {
    if (!NativeModule || typeof NativeModule.detectTargetFromVideo !== "function") {
      throw new Error("Automatic boundary scan needs the updated iOS build. Set the corners manually.");
    }
    return await NativeModule.detectTargetFromVideo(options) as TargetScanResult;
  },

  async isHoldAvailable(): Promise<boolean> {
    if (!NativeModule || typeof NativeModule.isHoldSupported !== "function") return false;
    try { return (await NativeModule.isHoldSupported()) === true; }
    catch { return false; }
  },

  async extractHoldFromVideo(options: { videoUri: string; targetFps?: number }): Promise<HoldPoseAnalysis> {
    if (!NativeModule || typeof NativeModule.extractHoldFromVideo !== "function") {
      throw new Error("Posture verification needs the updated iOS development build.");
    }
    return await NativeModule.extractHoldFromVideo(options) as HoldPoseAnalysis;
  },

  async isAvailable(): Promise<boolean> {
    if (!NativeModule) return false;
    try {
      return (await NativeModule.isSupported()) as boolean;
    } catch {
      return false;
    }
  },

  async extractFromVideo(options: ExtractFromVideoOptions): Promise<PoseSequencePayload> {
    if (!NativeModule) {
      throw new Error("PawsPose native module is not available in this environment.");
    }
    const result = await NativeModule.extractFromVideo(options);
    return result as PoseSequencePayload;
  },
};
