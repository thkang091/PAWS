import AVFoundation
import CoreImage
import CoreVideo
import Foundation
import ImageIO

// Replay harness only. The tracker source is compiled unchanged beside this file.
func replay() throws {
    guard CommandLine.arguments.count == 5 else {
        throw NSError(domain: "MatReplay", code: 1, userInfo: [NSLocalizedDescriptionKey: "Usage: replay video seed.json output.json fps"])
    }
    let video = URL(fileURLWithPath: CommandLine.arguments[1])
    let config = try JSONSerialization.jsonObject(with: Data(contentsOf: URL(fileURLWithPath: CommandLine.arguments[2]))) as! [String: Any]
    let seed = config["seed"] as! [String: Any]
    let seedTime = seed["timestampMs"] as! Double
    let corners = (seed["corners"] as! [[String: Double]]).map { PawsTargetPoint(x: $0["x"]!, y: $0["y"]!) }
    let fps = Double(CommandLine.arguments[4])!
    let asset = AVURLAsset(url: video)
    let duration = CMTimeGetSeconds(asset.duration)
    guard duration.isFinite, duration > 0, duration <= 90, seedTime >= 0, seedTime < duration * 1000 else {
        throw NSError(domain: "MatReplay", code: 2, userInfo: [NSLocalizedDescriptionKey: "Invalid video or seed time"])
    }
    let generator = AVAssetImageGenerator(asset: asset)
    generator.appliesPreferredTrackTransform = true
    generator.apertureMode = .encodedPixels
    generator.requestedTimeToleranceBefore = .zero
    generator.requestedTimeToleranceAfter = .zero
    let ciContext = CIContext(options: [.cacheIntermediates: false])
    let tracker = PawsTargetTracker()
    var frames: [[String: Any]] = []
    var seedDiagnostic: Any = NSNull()
    var previousTime = -Double.infinity
    let start = Date()
    for sample in 0..<Int(ceil((duration - seedTime / 1000) * fps)) {
        var actualTime = CMTime.zero
        let requested = seedTime / 1000 + Double(sample) / fps
        let image = try generator.copyCGImage(at: CMTime(seconds: requested, preferredTimescale: 60000), actualTime: &actualTime)
        let actualMs = CMTimeGetSeconds(actualTime) * 1000
        if actualMs <= previousTime { continue }
        previousTime = actualMs
        var optionalBuffer: CVPixelBuffer?
        let attributes: [CFString: Any] = [kCVPixelBufferCGImageCompatibilityKey: true, kCVPixelBufferCGBitmapContextCompatibilityKey: true,
                                         kCVPixelBufferIOSurfacePropertiesKey: [:]]
        guard CVPixelBufferCreate(kCFAllocatorDefault, image.width, image.height, kCVPixelFormatType_32BGRA,
                                 attributes as CFDictionary, &optionalBuffer) == kCVReturnSuccess,
              let buffer = optionalBuffer else {
            throw NSError(domain: "MatReplay", code: 3, userInfo: [NSLocalizedDescriptionKey: "Could not allocate decoded frame"])
        }
        ciContext.render(CIImage(cgImage: image), to: buffer)
        let frameId = frames.count
        let before = ProcessInfo.processInfo.systemUptime
        let update = tracker.process(pixelBuffer: buffer, orientation: .up, frameId: frameId, hostTimeMs: actualMs)
        var row = update.dictionary
        row["diagnostic"] = tracker.lastDiagnostic as Any? ?? NSNull()
        row["actualVideoMs"] = actualMs
        row["requestedVideoMs"] = requested * 1000
        row["processingMs"] = (ProcessInfo.processInfo.systemUptime - before) * 1000
        frames.append(row)
        if frameId == 0 {
            guard abs(actualMs - seedTime) <= 40 else {
                throw NSError(domain: "MatReplay", code: 4, userInfo: [NSLocalizedDescriptionKey: "Seed did not match an actual decoded frame"])
            }
            tracker.setSeed(PawsTargetSeed(id: config["id"] as! String, frameId: frameId, corners: corners), hostTimeMs: actualMs)
            seedDiagnostic = tracker.lastDiagnostic as Any? ?? NSNull()
        }
    }
    let output: [String: Any] = ["version": 1, "kind": "production-mat-tracker-replay", "platform": "macOS",
        "osVersion": ProcessInfo.processInfo.operatingSystemVersionString, "sampleFps": fps,
        "seed": seed, "seedDiagnostic": seedDiagnostic, "durationMs": duration * 1000, "elapsedMs": Date().timeIntervalSince(start) * 1000, "frames": frames,
        "limitation": "Stored-video Apple Vision execution; not an iPhone capture, UI, latency or thermal validation."]
    try JSONSerialization.data(withJSONObject: output, options: [.prettyPrinted, .sortedKeys])
        .write(to: URL(fileURLWithPath: CommandLine.arguments[3]))
    print("{\"status\":\"replayed\",\"frameCount\":\(frames.count)}")
}
do { try replay() }
catch { fputs("\(error)\n", stderr); exit(1) }
