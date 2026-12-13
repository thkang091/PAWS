import AVFoundation
import CoreGraphics
import CoreImage
import Foundation
import Vision

/// EXPERIMENT ONLY. Compile instead of the production extractor, never alongside it.
/// Frozen preprocessing: a full-frame dog detector supplies a 20%-per-edge padded
/// crop. The whole-frame pose request remains a multiple-animal veto. Every
/// eligible image uses the crop; posture labels/confidence do not select a winner.
/// No frames are interpolated and no joint confidence threshold is relaxed.
@available(iOS 17.0, *)
enum HoldPoseExtractor {
    static let preprocessingVersion = "dog-detector-crop-v1"
    static let cropPadding: CGFloat = 0.20
    static let minimumCropSide: CGFloat = 64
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
        let wholeFramePoseRequest = VNDetectAnimalBodyPoseRequest()
        let cropPoseRequest = VNDetectAnimalBodyPoseRequest()
        let animalRequest = VNRecognizeAnimalsRequest()
        // Cancel both decode and pending Vision work on expiry. Check the
        // monotonic deadline again after inference before accepting a result.
        let timeout = DispatchSource.makeTimerSource(queue: DispatchQueue.global(qos: .utility))
        timeout.schedule(deadline: .now() + max(0, deadline - ProcessInfo.processInfo.systemUptime))
        timeout.setEventHandler {
            wholeFramePoseRequest.cancel()
            cropPoseRequest.cancel()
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
                    // Detect on the entire upright image before cropping. A crop
                    // may not hide a second dog seen by either whole-frame request.
                    try VNImageRequestHandler(cgImage: image, orientation: .up).perform([animalRequest, wholeFramePoseRequest])
                    guard ProcessInfo.processInfo.systemUptime < deadline else {
                        return unknown(timestampMs: timestampMs, width: image.width, height: image.height)
                    }
                    let animals = animalRequest.results ?? []
                    let wholeFramePoses = wholeFramePoseRequest.results ?? []
                    let wholeFrameCount = max(animals.count, wholeFramePoses.count)
                    guard animals.count == 1, wholeFramePoses.count <= 1,
                          let dog = animals.first,
                          dog.labels.contains(where: { $0.identifier.lowercased() == "dog" && $0.confidence >= 0.6 }),
                          let rect = paddedCropRect(dog.boundingBox, width: image.width, height: image.height),
                          let crop = image.cropping(to: rect),
                          crop.width == Int(rect.width), crop.height == Int(rect.height) else {
                        return unknown(timestampMs: timestampMs, width: image.width, height: image.height, count: wholeFrameCount)
                    }
                    try VNImageRequestHandler(cgImage: crop, orientation: .up).perform([cropPoseRequest])
                    return observation(timestampMs: timestampMs, width: image.width, height: image.height,
                                       poses: cropPoseRequest.results ?? [], animals: animals,
                                       wholeFramePoseCount: wholeFramePoses.count, cropRect: rect)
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
                "experimental": true, "preprocessingVersion": preprocessingVersion,
                "sampleIntervalMs": intervalMs, "frames": frames]
    }

    static func unknown(timestampMs: Double, width: Int, height: Int, count: Int = 0) -> [String: Any] {
        ["timestampMs": timestampMs, "frameWidth": width, "frameHeight": height,
         "animalCount": count, "state": "unknown", "keypoints": [String: Any]()]
    }

    static func observation(timestampMs: Double, width: Int, height: Int,
                            poses: [VNAnimalBodyPoseObservation], animals: [VNRecognizedObjectObservation],
                            wholeFramePoseCount: Int, cropRect: CGRect) -> [String: Any] {
        let count = max(max(poses.count, animals.count), wholeFramePoseCount)
        let dogs = animals.filter { animal in
            animal.labels.contains { $0.identifier.lowercased() == "dog" && $0.confidence >= 0.6 }
        }
        guard count == 1, poses.count == 1, dogs.count == 1, let pose = poses.first else {
            return unknown(timestampMs: timestampMs, width: width, height: height, count: count)
        }
        var keypoints: [String: Any] = [:]
        for (name, joint) in joints {
            guard let point = try? pose.recognizedPoint(joint), point.confidence.isFinite,
                  point.confidence >= 0, point.confidence <= 1,
                  let mapped = fullFramePoint(CGPoint(x: point.x, y: point.y), cropRect: cropRect,
                                              width: width, height: height) else { continue }
            keypoints[name] = ["x": mapped.x, "y": mapped.y, "confidence": point.confidence]
        }
        return ["timestampMs": timestampMs, "frameWidth": width, "frameHeight": height,
                "animalCount": count, "state": "pose", "keypoints": keypoints,
                "preprocessing": ["version": preprocessingVersion, "wholeFrameAnimalCount": animals.count,
                    "wholeFramePoseCount": wholeFramePoseCount,
                    "cropPixelsTopLeft": ["x": cropRect.minX, "y": cropRect.minY,
                        "width": cropRect.width, "height": cropRect.height]]]
    }

    /// Vision bounding boxes are normalized with a lower-left origin. The input
    /// CGImage already has its video preferredTransform baked in, so .up is used
    /// for both requests. CGImage cropping addresses the first pixel/row as (0,0):
    /// convert the box to top-left pixel coordinates before padding and clipping.
    /// https://developer.apple.com/documentation/vision/vndetectedobjectobservation/boundingbox
    /// https://developer.apple.com/documentation/coregraphics/cgimage/cropping(to:)
    static func paddedCropRect(_ box: CGRect, width: Int, height: Int) -> CGRect? {
        guard width >= Int(minimumCropSide), height >= Int(minimumCropSide),
              box.minX.isFinite, box.minY.isFinite, box.width.isFinite, box.height.isFinite,
              box.minX >= 0, box.minY >= 0, box.maxX <= 1, box.maxY <= 1,
              box.width > 0, box.height > 0 else { return nil }
        let imageWidth = CGFloat(width), imageHeight = CGFloat(height)
        let centerX = box.midX * imageWidth
        let centerY = (1 - box.midY) * imageHeight
        let cropWidth = min(imageWidth, max(minimumCropSide, box.width * imageWidth * (1 + 2 * cropPadding)))
        let cropHeight = min(imageHeight, max(minimumCropSide, box.height * imageHeight * (1 + 2 * cropPadding)))
        // Shift the padded window at an image edge so it keeps its requested size
        // while containing the complete detector box. Do not pad fabricated pixels.
        let x = min(max(0, centerX - cropWidth / 2), imageWidth - cropWidth)
        let y = min(max(0, centerY - cropHeight / 2), imageHeight - cropHeight)
        let bounds = CGRect(x: 0, y: 0, width: imageWidth, height: imageHeight)
        let crop = CGRect(x: x, y: y, width: cropWidth, height: cropHeight).integral.intersection(bounds)
        guard !crop.isNull, crop.width >= minimumCropSide, crop.height >= minimumCropSide else { return nil }
        return crop
    }

    /// Return coordinates in the ORIGINAL upright frame, normalized top-left.
    /// Use the exact integral crop rectangle actually supplied to CGImage,
    /// not the pre-rounded detector box. No clamping of invented out-of-image joints.
    static func fullFramePoint(_ point: CGPoint, cropRect: CGRect, width: Int, height: Int) -> CGPoint? {
        guard width > 0, height > 0, point.x.isFinite, point.y.isFinite,
              point.x >= 0, point.x <= 1, point.y >= 0, point.y <= 1,
              cropRect.minX.isFinite, cropRect.minY.isFinite,
              cropRect.width.isFinite, cropRect.height.isFinite,
              cropRect.width > 0, cropRect.height > 0,
              cropRect.minX >= 0, cropRect.minY >= 0,
              cropRect.maxX <= CGFloat(width), cropRect.maxY <= CGFloat(height) else { return nil }
        let mapped = CGPoint(x: (cropRect.minX + point.x * cropRect.width) / CGFloat(width),
                             y: (cropRect.minY + (1 - point.y) * cropRect.height) / CGFloat(height))
        guard mapped.x.isFinite, mapped.y.isFinite, mapped.x >= 0, mapped.x <= 1,
              mapped.y >= 0, mapped.y <= 1 else { return nil }
        return mapped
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
