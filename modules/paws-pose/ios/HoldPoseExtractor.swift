import AVFoundation
import CoreImage
import Foundation
import Vision

/// The game receives observations, never an invented success label. Every sampled
/// frame remains in the sequence, including missing, ambiguous and occluded poses.
@available(iOS 17.0, *)
enum HoldPoseExtractor {
    enum ExtractionError: LocalizedError {
        case invalidVideo, invalidRate, readFailed, timedOut
        var errorDescription: String? {
            switch self {
            case .invalidVideo: return "A readable local video of at most three minutes is required."
            case .invalidRate: return "The analysis frame rate is invalid."
            case .readFailed: return "The complete video could not be decoded."
            case .timedOut: return "The video check took too long. Try a shorter recording."
            }
        }
    }

    static func extract(videoURI: String, targetFPS: Double) throws -> [String: Any] {
        let deadline = ProcessInfo.processInfo.systemUptime + 120
        guard targetFPS.isFinite, targetFPS >= 2, targetFPS <= 15 else { throw ExtractionError.invalidRate }
        let url = videoURI.hasPrefix("file://") ? URL(string: videoURI) : URL(fileURLWithPath: videoURI)
        guard let url, url.isFileURL, FileManager.default.fileExists(atPath: url.path) else { throw ExtractionError.invalidVideo }
        let asset = AVURLAsset(url: url)
        let durationMs = CMTimeGetSeconds(asset.duration) * 1000
        guard durationMs.isFinite, durationMs > 0, durationMs <= 180_000,
              let track = asset.tracks(withMediaType: .video).first else { throw ExtractionError.invalidVideo }
        let transform = track.preferredTransform
        let reader = try AVAssetReader(asset: asset)
        let output = AVAssetReaderTrackOutput(track: track, outputSettings: [
            kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA
        ])
        output.alwaysCopiesSampleData = false
        guard reader.canAdd(output) else { throw ExtractionError.readFailed }
        reader.add(output)
        guard reader.startReading() else { throw ExtractionError.readFailed }
        let poseRequest = VNDetectAnimalBodyPoseRequest()
        let animalRequest = VNRecognizeAnimalsRequest()
        // Cancel both decode and pending Vision work on expiry. Check the
        // monotonic deadline again after inference before accepting a result.
        let timeout = DispatchSource.makeTimerSource(queue: DispatchQueue.global(qos: .utility))
        timeout.schedule(deadline: .now() + max(0, deadline - ProcessInfo.processInfo.systemUptime))
        timeout.setEventHandler {
            poseRequest.cancel()
            animalRequest.cancel()
            reader.cancelReading()
        }
        timeout.resume()
        defer {
            timeout.cancel()
            if reader.status == .reading { reader.cancelReading() }
        }
        let context = CIContext(options: [.cacheIntermediates: false])
        let intervalMs = 1000 / targetFPS
        var nextSampleMs = 0.0
        var frames: [[String: Any]] = []

        while let sample = output.copyNextSampleBuffer() {
            guard ProcessInfo.processInfo.systemUptime < deadline else { throw ExtractionError.timedOut }
            // This is the decoded frame's presentation timestamp, not the time
            // requested from an image generator or the inference callback time.
            let timestampMs = CMTimeGetSeconds(CMSampleBufferGetPresentationTimeStamp(sample)) * 1000
            guard timestampMs.isFinite, timestampMs >= 0 else { throw ExtractionError.readFailed }
            if timestampMs + 0.01 < nextSampleMs { continue }
            nextSampleMs = timestampMs + intervalMs
            let frame: [String: Any] = autoreleasepool {
                guard let pixelBuffer = CMSampleBufferGetImageBuffer(sample) else {
                    return unknown(timestampMs: timestampMs, width: 0, height: 0)
                }
                let oriented = CIImage(cvPixelBuffer: pixelBuffer).transformed(by: transform)
                guard let image = context.createCGImage(oriented, from: oriented.extent) else {
                    return unknown(timestampMs: timestampMs, width: 0, height: 0)
                }
                do {
                    try VNImageRequestHandler(cgImage: image, orientation: .up).perform([poseRequest, animalRequest])
                    return observation(timestampMs: timestampMs, width: image.width, height: image.height,
                                       poses: poseRequest.results ?? [], animals: animalRequest.results ?? [])
                } catch {
                    return unknown(timestampMs: timestampMs, width: image.width, height: image.height)
                }
            }
            guard ProcessInfo.processInfo.systemUptime < deadline else { throw ExtractionError.timedOut }
            frames.append(frame)
        }
        guard ProcessInfo.processInfo.systemUptime < deadline else { throw ExtractionError.timedOut }
        guard reader.status == .completed, !frames.isEmpty else { throw ExtractionError.readFailed }
        return ["version": 1, "source": "apple-vision-animal-pose-v1", "durationMs": durationMs,
                "sampleIntervalMs": intervalMs, "frames": frames]
    }

    static func unknown(timestampMs: Double, width: Int, height: Int, count: Int = 0) -> [String: Any] {
        ["timestampMs": timestampMs, "frameWidth": width, "frameHeight": height,
         "animalCount": count, "state": "unknown", "keypoints": [String: Any]()]
    }

    static func observation(timestampMs: Double, width: Int, height: Int,
                            poses: [VNAnimalBodyPoseObservation], animals: [VNRecognizedObjectObservation]) -> [String: Any] {
        let count = max(poses.count, animals.count)
        let dogs = animals.filter { animal in
            animal.labels.contains { $0.identifier.lowercased() == "dog" && $0.confidence >= 0.6 }
        }
        guard count == 1, poses.count == 1, dogs.count == 1, let pose = poses.first else {
            return unknown(timestampMs: timestampMs, width: width, height: height, count: count)
        }
        var keypoints: [String: Any] = [:]
        for (name, joint) in joints {
            guard let point = try? pose.recognizedPoint(joint), point.x.isFinite, point.y.isFinite else { continue }
            keypoints[name] = ["x": point.x, "y": 1 - point.y, "confidence": point.confidence]
        }
        return ["timestampMs": timestampMs, "frameWidth": width, "frameHeight": height,
                "animalCount": count, "state": "pose", "keypoints": keypoints]
    }

    // Explicit names avoid depending on Vision's opaque raw-value strings, and
    // keep actual knees/elbows distinct from the old training shoulder proxies.
    static let joints: [(String, VNAnimalBodyPoseObservation.JointName)] = [
        ("nose", .nose), ("neck", .neck), ("leftEye", .leftEye), ("rightEye", .rightEye),
        ("leftFrontElbow", .leftFrontElbow), ("rightFrontElbow", .rightFrontElbow),
        ("leftFrontKnee", .leftFrontKnee), ("rightFrontKnee", .rightFrontKnee),
        ("leftFrontPaw", .leftFrontPaw), ("rightFrontPaw", .rightFrontPaw),
        ("leftBackElbow", .leftBackElbow), ("rightBackElbow", .rightBackElbow),
        ("leftBackKnee", .leftBackKnee), ("rightBackKnee", .rightBackKnee),
        ("leftBackPaw", .leftBackPaw), ("rightBackPaw", .rightBackPaw),
        ("tailTop", .tailTop), ("tailMiddle", .tailMiddle), ("tailBottom", .tailBottom)
    ]
}
