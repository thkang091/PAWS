import Foundation
import Vision

// Compile this entry point together with the application's unmodified
// modules/paws-pose/ios/HoldPoseExtractor.swift. It is not a replacement model.
func emit(_ value: [String: Any]) {
    if let data = try? JSONSerialization.data(withJSONObject: value, options: [.sortedKeys]),
       let line = String(data: data, encoding: .utf8) {
        print(line)
    }
}

guard CommandLine.arguments.count == 4,
      let fps = Double(CommandLine.arguments[2]), fps.isFinite else {
    emit(["status": "error", "message": "Expected video path, sample FPS and output JSON path."])
    exit(2)
}
guard #available(macOS 14.0, *) else {
    emit(["status": "error", "message": "Apple animal pose requires macOS 14 or later."])
    exit(2)
}

let started = ProcessInfo.processInfo.systemUptime
do {
    let analysis = try HoldPoseExtractor.extract(videoURI: CommandLine.arguments[1], targetFPS: fps)
    let data = try JSONSerialization.data(withJSONObject: analysis, options: [.sortedKeys])
    try data.write(to: URL(fileURLWithPath: CommandLine.arguments[3]), options: .atomic)
    let frames = analysis["frames"] as? [[String: Any]] ?? []
    emit([
        "status": "extracted",
        "runtimePlatform": "macOS",
        "osVersion": ProcessInfo.processInfo.operatingSystemVersionString,
        "poseRequestRevision": VNDetectAnimalBodyPoseRequest().revision,
        "animalRequestRevision": VNRecognizeAnimalsRequest().revision,
        "frameCount": frames.count,
        "poseFrameCount": frames.filter { $0["state"] as? String == "pose" }.count,
        "elapsedMs": (ProcessInfo.processInfo.systemUptime - started) * 1000
    ])
} catch {
    emit([
        "status": "error",
        "runtimePlatform": "macOS",
        "message": error.localizedDescription,
        "elapsedMs": (ProcessInfo.processInfo.systemUptime - started) * 1000
    ])
    exit(1)
}
