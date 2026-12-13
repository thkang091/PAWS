import Foundation
import Vision

// Compiled with an exact byte copy of production TargetRectangleDetector.swift.
// An arbitrary center tap is NOT a target label or an accuracy measurement.
func emit(_ value: [String: Any]) {
    if let data = try? JSONSerialization.data(withJSONObject: value, options: [.sortedKeys]),
       let line = String(data: data, encoding: .utf8) { print(line) }
}

guard CommandLine.arguments.count == 3 else {
    emit(["status": "error", "message": "Expected a local video path and output JSON path."])
    exit(2)
}
let started = ProcessInfo.processInfo.systemUptime
do {
    let scan = try TargetRectangleDetector.detect(
        videoURI: URL(fileURLWithPath: CommandLine.arguments[1]).absoluteString,
        tapX: 0.5, tapY: 0.5, viewportWidth: 390, viewportHeight: 844, mirrored: false
    )
    let data = try JSONSerialization.data(withJSONObject: scan, options: [.sortedKeys])
    try data.write(to: URL(fileURLWithPath: CommandLine.arguments[2]), options: .atomic)
    emit([
        "status": "scanned", "runtimePlatform": "macOS",
        "osVersion": ProcessInfo.processInfo.operatingSystemVersionString,
        "rectangleRequestRevision": VNDetectRectanglesRequestRevision1,
        "elapsedMs": (ProcessInfo.processInfo.systemUptime - started) * 1000
    ])
} catch {
    emit([
        "status": "error", "runtimePlatform": "macOS",
        "message": error.localizedDescription,
        "elapsedMs": (ProcessInfo.processInfo.systemUptime - started) * 1000
    ])
    exit(1)
}
