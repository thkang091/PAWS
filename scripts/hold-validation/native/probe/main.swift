import AVFoundation
import CoreImage
import Foundation
import Vision

// Diagnostics only. This repeats the production decode/orientation/sample path,
// and calls its unchanged observation() and joints mapping. Its richer output
// is deliberately not a HoldPoseAnalysis and must never enter scoring.
func emit(_ value: [String: Any]) {
    if let data = try? JSONSerialization.data(withJSONObject: value, options: [.sortedKeys]),
       let line = String(data: data, encoding: .utf8) { print(line) }
}
func rect(_ value: CGRect) -> [String: Double] {
    ["x": Double(value.origin.x), "y": Double(value.origin.y), "width": Double(value.width), "height": Double(value.height)]
}

@available(macOS 14.0, *)
func probe(videoURI: String, targetFPS: Double) throws -> [String: Any] {
    let deadline = ProcessInfo.processInfo.systemUptime + 120
    guard targetFPS.isFinite, targetFPS >= 2, targetFPS <= 15 else { throw HoldPoseExtractor.ExtractionError.invalidRate }
    let url = videoURI.hasPrefix("file://") ? URL(string: videoURI) : URL(fileURLWithPath: videoURI)
    guard let url, url.isFileURL, FileManager.default.fileExists(atPath: url.path) else { throw HoldPoseExtractor.ExtractionError.invalidVideo }
    let asset = AVURLAsset(url: url)
    let durationMs = CMTimeGetSeconds(asset.duration) * 1000
    guard durationMs.isFinite, durationMs > 0, durationMs <= 180_000,
          let track = asset.tracks(withMediaType: .video).first else { throw HoldPoseExtractor.ExtractionError.invalidVideo }
    let transform = track.preferredTransform
    let reader = try AVAssetReader(asset: asset)
    let output = AVAssetReaderTrackOutput(track: track, outputSettings: [
        kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA
    ])
    output.alwaysCopiesSampleData = false
    guard reader.canAdd(output) else { throw HoldPoseExtractor.ExtractionError.readFailed }
    reader.add(output)
    guard reader.startReading() else { throw HoldPoseExtractor.ExtractionError.readFailed }
    let poseRequest = VNDetectAnimalBodyPoseRequest()
    let animalRequest = VNRecognizeAnimalsRequest()
    let timeout = DispatchSource.makeTimerSource(queue: DispatchQueue.global(qos: .utility))
    timeout.schedule(deadline: .now() + max(0, deadline - ProcessInfo.processInfo.systemUptime))
    timeout.setEventHandler { poseRequest.cancel(); animalRequest.cancel(); reader.cancelReading() }
    timeout.resume()
    defer { timeout.cancel(); if reader.status == .reading { reader.cancelReading() } }
    let context = CIContext(options: [.cacheIntermediates: false])
    let intervalMs = 1000 / targetFPS
    var nextSampleMs = 0.0
    var frames: [[String: Any]] = []
    while let sample = output.copyNextSampleBuffer() {
        guard ProcessInfo.processInfo.systemUptime < deadline else { throw HoldPoseExtractor.ExtractionError.timedOut }
        let timestampMs = CMTimeGetSeconds(CMSampleBufferGetPresentationTimeStamp(sample)) * 1000
        guard timestampMs.isFinite, timestampMs >= 0 else { throw HoldPoseExtractor.ExtractionError.readFailed }
        if timestampMs + 0.01 < nextSampleMs { continue }
        nextSampleMs = timestampMs + intervalMs
        let frame: [String: Any] = autoreleasepool {
            guard let pixelBuffer = CMSampleBufferGetImageBuffer(sample) else {
                return ["timestampMs": timestampMs, "status": "missing_pixel_buffer"]
            }
            let oriented = CIImage(cvPixelBuffer: pixelBuffer).transformed(by: transform)
            guard let image = context.createCGImage(oriented, from: oriented.extent) else {
                return ["timestampMs": timestampMs, "status": "image_creation_failed"]
            }
            do {
                try VNImageRequestHandler(cgImage: image, orientation: .up).perform([poseRequest, animalRequest])
                let poses = poseRequest.results ?? []
                let animals = animalRequest.results ?? []
                let poseRows: [[String: Any]] = poses.map { pose in
                    var points: [String: Any] = [:]
                    var visible: [CGPoint] = []
                    for (name, joint) in HoldPoseExtractor.joints {
                        guard let point = try? pose.recognizedPoint(joint), point.x.isFinite, point.y.isFinite else { continue }
                        points[name] = ["x": point.x, "y": 1 - point.y, "confidence": point.confidence]
                        if point.confidence > 0 { visible.append(CGPoint(x: point.x, y: 1 - point.y)) }
                    }
                    var row: [String: Any] = ["confidence": pose.confidence, "keypoints": points]
                    if let minX = visible.map({ $0.x }).min(), let maxX = visible.map({ $0.x }).max(),
                       let minY = visible.map({ $0.y }).min(), let maxY = visible.map({ $0.y }).max() {
                        row["jointExtentTopLeft"] = rect(CGRect(x: minX, y: minY, width: maxX - minX, height: maxY - minY))
                    }
                    return row
                }
                let animalRows: [[String: Any]] = animals.map { animal in
                    ["confidence": animal.confidence,
                     "boundingBoxBottomLeft": rect(animal.boundingBox),
                     "labels": animal.labels.map { ["identifier": $0.identifier, "confidence": $0.confidence] as [String: Any] },
                     "passesProductionDogLabel": animal.labels.contains { $0.identifier.lowercased() == "dog" && $0.confidence >= 0.6 }]
                }
                let production = HoldPoseExtractor.observation(timestampMs: timestampMs,
                    width: image.width, height: image.height, poses: poses, animals: animals)
                return ["timestampMs": timestampMs, "status": "observed", "frameWidth": image.width, "frameHeight": image.height,
                        "poseCount": poses.count, "animalCount": animals.count,
                        "productionState": production["state"] ?? "unknown",
                        "productionAnimalCount": production["animalCount"] ?? 0,
                        "poses": poseRows, "animals": animalRows]
            } catch {
                let error = error as NSError
                return ["timestampMs": timestampMs, "status": "vision_error", "frameWidth": image.width, "frameHeight": image.height,
                        "error": ["domain": error.domain, "code": error.code, "description": error.localizedDescription]]
            }
        }
        guard ProcessInfo.processInfo.systemUptime < deadline else { throw HoldPoseExtractor.ExtractionError.timedOut }
        frames.append(frame)
    }
    guard ProcessInfo.processInfo.systemUptime < deadline else { throw HoldPoseExtractor.ExtractionError.timedOut }
    guard reader.status == .completed, !frames.isEmpty else { throw HoldPoseExtractor.ExtractionError.readFailed }
    return ["kind": "animal-detection-probe-v1", "diagnosticsOnly": true,
            "durationMs": durationMs, "sampleIntervalMs": intervalMs, "frames": frames,
            "poseRequestRevision": poseRequest.revision, "animalRequestRevision": animalRequest.revision,
            "coordinateNote": "keypoints/jointExtent use top-left origin; animal boundingBox uses Vision bottom-left origin; jointExtent is not a detector bounding box"]
}

guard CommandLine.arguments.count == 4, let fps = Double(CommandLine.arguments[2]), fps.isFinite else {
    emit(["status": "error", "message": "Expected video path, FPS and probe output path."]); exit(2)
}
guard #available(macOS 14.0, *) else {
    emit(["status": "error", "message": "macOS 14 or later is required."]); exit(2)
}
let started = ProcessInfo.processInfo.systemUptime
do {
    let result = try probe(videoURI: CommandLine.arguments[1], targetFPS: fps)
    try JSONSerialization.data(withJSONObject: result, options: [.sortedKeys])
        .write(to: URL(fileURLWithPath: CommandLine.arguments[3]), options: .atomic)
    emit(["status": "probed", "runtimePlatform": "macOS", "osVersion": ProcessInfo.processInfo.operatingSystemVersionString,
          "frameCount": (result["frames"] as? [[String: Any]])?.count ?? 0,
          "elapsedMs": (ProcessInfo.processInfo.systemUptime - started) * 1000])
} catch {
    emit(["status": "error", "message": error.localizedDescription]); exit(1)
}
