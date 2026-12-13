import AVFoundation
import Foundation
import Vision

/// Setup-only detection on a real local video frame. It detects rectangular edges,
/// not the semantic identity of a mat. The user must review/adjust every boundary.
enum TargetRectangleDetector {
    static func detect(videoURI: String, tapX: Double, tapY: Double,
                       viewportWidth: Double, viewportHeight: Double,
                       mirrored: Bool) throws -> [String: Any] {
        guard let url = URL(string: videoURI), url.isFileURL,
              FileManager.default.fileExists(atPath: url.path),
              [tapX, tapY, viewportWidth, viewportHeight].allSatisfy({ $0.isFinite }),
              (0...1).contains(tapX), (0...1).contains(tapY),
              viewportWidth > 0, viewportHeight > 0,
              viewportWidth <= 10000, viewportHeight <= 10000 else {
            throw error("A local camera scan and valid preview dimensions are required.")
        }
        let asset = AVURLAsset(url: url)
        let duration = CMTimeGetSeconds(asset.duration)
        guard duration.isFinite, duration > 0, duration <= 5,
              !asset.tracks(withMediaType: .video).isEmpty else {
            throw error("Use a short camera scan of five seconds or less.")
        }
        let generator = AVAssetImageGenerator(asset: asset)
        // This matches HoldPoseExtractor's upright preferred-transform image space.
        generator.appliesPreferredTrackTransform = true
        generator.apertureMode = .encodedPixels
        generator.maximumSize = CGSize(width: 1920, height: 1920)
        generator.requestedTimeToleranceBefore = .zero
        generator.requestedTimeToleranceAfter = CMTime(seconds: 0.2, preferredTimescale: 600)
        let request = VNDetectRectanglesRequest()
        request.revision = VNDetectRectanglesRequestRevision1
        request.maximumObservations = 12
        request.minimumConfidence = 0.55
        request.minimumAspectRatio = 0.15
        request.maximumAspectRatio = 1
        request.minimumSize = 0.06
        request.quadratureTolerance = 35
        let deadline = Date().addingTimeInterval(8)
        let cancel = DispatchWorkItem {
            request.cancel()
            generator.cancelAllCGImageGeneration()
        }
        DispatchQueue.global(qos: .utility).asyncAfter(deadline: .now() + 8, execute: cancel)
        defer { cancel.cancel() }
        var actualTime = CMTime.zero
        let image = try generator.copyCGImage(at: CMTime(seconds: min(0.1, duration / 2), preferredTimescale: 600), actualTime: &actualTime)
        guard Date() < deadline else { throw error("The boundary scan took too long. Set the corners manually.") }
        try VNImageRequestHandler(cgImage: image, orientation: .up).perform([request])
        guard Date() < deadline else { throw error("The boundary scan took too long. Set the corners manually.") }

        let width = Double(image.width), height = Double(image.height)
        let scale = max(viewportWidth / width, viewportHeight / height)
        let displayedWidth = width * scale, displayedHeight = height * scale
        let previewX = (tapX * viewportWidth + (displayedWidth - viewportWidth) / 2) / displayedWidth
        let imageTap = CGPoint(x: mirrored ? 1 - previewX : previewX,
                               y: (tapY * viewportHeight + (displayedHeight - viewportHeight) / 2) / displayedHeight)
        let rectangles: [(points: [CGPoint], confidence: Float)] = (request.results ?? []).compactMap { result in
            // Vision uses lower-left; persist upright video top-left coordinates.
            let points = [result.topLeft, result.topRight, result.bottomRight, result.bottomLeft]
                .map { CGPoint(x: $0.x, y: 1 - $0.y) }
            guard points.allSatisfy({ $0.x.isFinite && $0.y.isFinite && (0...1).contains($0.x) && (0...1).contains($0.y) }),
                  area(points) >= 0.0025,
                  (0..<4).allSatisfy({ hypot(points[$0].x - points[($0 + 1) % 4].x, points[$0].y - points[($0 + 1) % 4].y) >= 0.02 }) else { return nil }
            return (points, result.confidence)
        }.sorted { area($0.points) < area($1.points) }
        // Only choose an actually detected polygon that contains the user's tap.
        // A distant rectangle is never substituted as an apparent successful scan.
        let selected = rectangles.firstIndex { contains(imageTap, $0.points) }
        let timestamp = CMTimeGetSeconds(actualTime) * 1000
        return [
            "version": 1, "source": "apple-vision-rectangles-v1",
            "frameWidth": image.width, "frameHeight": image.height,
            "timestampMs": timestamp.isFinite ? max(0, timestamp) : 0,
            "candidates": rectangles.map { item in
                ["corners": item.points.map { ["x": Double($0.x), "y": Double($0.y)] },
                 "confidence": Double(item.confidence)] as [String: Any]
            },
            "selectedIndex": selected.map { $0 as Any } ?? NSNull()
        ]
    }

    private static func area(_ p: [CGPoint]) -> CGFloat {
        abs((0..<4).reduce(CGFloat.zero) { sum, i in
            sum + p[i].x * p[(i + 1) % 4].y - p[(i + 1) % 4].x * p[i].y
        }) / 2
    }

    private static func contains(_ point: CGPoint, _ p: [CGPoint]) -> Bool {
        let turns = (0..<4).map { i in
            let a = p[i], b = p[(i + 1) % 4]
            return (b.x - a.x) * (point.y - a.y) - (b.y - a.y) * (point.x - a.x)
        }
        return turns.allSatisfy { $0 >= -0.000001 } || turns.allSatisfy { $0 <= 0.000001 }
    }

    private static func error(_ message: String) -> NSError {
        NSError(domain: "PawsTargetScan", code: 1, userInfo: [NSLocalizedDescriptionKey: message])
    }
}
