/**
 * PawsPoseModule.swift
 *
 * Expo native module that exposes CoreMLPoseExtractor to JavaScript.
 *
 * Registered under the name "PawsPose".
 *
 * JavaScript usage (via modules/paws-pose/index.ts):
 *
 *   import { PawsPoseModule } from "paws-pose";
 *
 *   const supported = await PawsPoseModule.isSupported();
 *   const result = await PawsPoseModule.extractFromVideo({
 *     videoUri:        capture.uri,
 *     verificationId: verification.id,
 *     activityId:     "sit",
 *     targetFps:      8,
 *     minFrameConfidence: 0.20,
 *   });
 *   // result.frames, result.benchmark, ...
 *
 * Build requirement
 * -----------------
 * This module requires a development build (expo-modules-core).
 * It is NOT available in Expo Go. The JS layer detects absence of the native
 * module and falls back to server-side video upload automatically.
 */

import ExpoModulesCore
import Foundation

public class PawsPoseModule: Module {

    public func definition() -> ModuleDefinition {
        Name("PawsPose")

        AsyncFunction("isTargetScanSupported") { () -> Bool in true }

        AsyncFunction("detectTargetFromVideo") { (options: [String: Any], promise: Promise) in
            guard let uri = options["videoUri"] as? String,
                  let tap = options["tap"] as? [String: Any],
                  let x = tap["x"] as? Double, let y = tap["y"] as? Double,
                  let viewport = options["viewport"] as? [String: Any],
                  let width = viewport["width"] as? Double, let height = viewport["height"] as? Double else {
                promise.reject("INVALID_TARGET_SCAN", "A camera scan, tap and preview dimensions are required.")
                return
            }
            let mirrored = (options["mirrored"] as? Bool) ?? false
            DispatchQueue.global(qos: .userInitiated).async {
                do {
                    promise.resolve(try TargetRectangleDetector.detect(videoURI: uri, tapX: x, tapY: y,
                        viewportWidth: width, viewportHeight: height, mirrored: mirrored))
                } catch {
                    promise.reject("TARGET_SCAN_FAILED", error.localizedDescription)
                }
            }
        }

        // Check if on-device extraction is supported.
        AsyncFunction("isSupported") { () -> Bool in
            return CoreMLPoseExtractor.isSupported()
        }

        AsyncFunction("isHoldSupported") { () -> Bool in
            if #available(iOS 17.0, *) { return true }
            return false
        }

        AsyncFunction("extractHoldFromVideo") { (options: [String: Any], promise: Promise) in
            guard let uri = options["videoUri"] as? String else {
                promise.reject("INVALID_ARGS", "A local recording is required.")
                return
            }
            guard #available(iOS 17.0, *) else {
                promise.reject("HOLD_UNAVAILABLE", "Posture verification requires iOS 17 or later.")
                return
            }
            let fps = (options["targetFps"] as? Double) ?? 8
            DispatchQueue.global(qos: .userInitiated).async {
                do {
                    let result = try HoldPoseExtractor.extract(videoURI: uri, targetFPS: fps)
                    promise.resolve(result)
                } catch {
                    promise.reject("HOLD_EXTRACTION_FAILED", "The recording could not be checked: \(error.localizedDescription)")
                }
            }
        }

        // Main extraction entry point.
        AsyncFunction("extractFromVideo") {
            (
                options: [String: Any],
                promise: Promise
            ) in

            guard let videoUri = options["videoUri"] as? String,
                  let verificationId = options["verificationId"] as? String,
                  let activityId = options["activityId"] as? String
            else {
                promise.reject(
                    "INVALID_ARGS",
                    "extractFromVideo requires videoUri, verificationId, and activityId."
                )
                return
            }

            let targetFps = (options["targetFps"] as? Double) ?? 8.0
            let minFrameConfidence = (options["minFrameConfidence"] as? Double).map { Float($0) } ?? 0.20

            let config = PoseExtractionConfig(
                targetFps: targetFps,
                minFrameConfidence: minFrameConfidence,
                ringBufferCapacity: 600
            )

            CoreMLPoseExtractor.extractFromVideo(
                videoURI: videoUri,
                verificationId: verificationId,
                activityId: activityId,
                config: config
            ) { result in
                switch result {
                case .success(let payload):
                    // Encode the payload to a JSON-compatible dictionary.
                    do {
                        let encoder = JSONEncoder()
                        let data = try encoder.encode(payload)
                        let dict = try JSONSerialization.jsonObject(with: data, options: [])
                        promise.resolve(dict)
                    } catch {
                        promise.reject("ENCODE_ERROR", "Failed to encode pose payload: \(error)")
                    }

                case .failure(let reason):
                    promise.reject("EXTRACTION_FAILED", reason.rawValue)
                }
            }
        }
    }
}
