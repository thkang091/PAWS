import AVFoundation
import CoreImage
import CoreVideo
import Foundation
import ImageIO
import Vision

// Evaluation-only replay. The production scanner receives tap/frame data only,
// never the manual reference corners. It is freshly initialized for every query.
@main
enum AutoMatReplay {
  static func main() {
    do { try replay() }
    catch { fputs("\(error)\n", stderr); exit(1) }
  }

  static func replay() throws {
    guard CommandLine.arguments.count == 4 else { throw failure("Usage: auto-replay video queries.json output.json") }
    let asset = AVURLAsset(url: URL(fileURLWithPath: CommandLine.arguments[1]))
    let queries = try JSONSerialization.jsonObject(with: Data(contentsOf: URL(fileURLWithPath: CommandLine.arguments[2]))) as! [[String: Any]]
    let generator = AVAssetImageGenerator(asset: asset)
    generator.appliesPreferredTrackTransform = true
    generator.apertureMode = .encodedPixels
    generator.requestedTimeToleranceBefore = .zero
    generator.requestedTimeToleranceAfter = .zero
    let context = CIContext(options: [.cacheIntermediates: false])
    var rows: [[String: Any]] = []
    for query in queries {
      let queryId = query["id"] as! String
      let referenceMs = query["timestampMs"] as! Double
      let delayMs = (query["delayMs"] as? Double) ?? 0
      guard delayMs.isFinite, delayMs >= 0, delayMs <= 500 else { throw failure("Invalid replay delay") }
      let latestRequestedMs = referenceMs + delayMs
      let tap = query["tap"] as! [String: Double]
      let tracker = PawsTargetTracker()
      let warmStart = max(0, referenceMs - 700)
      var samples: [[String: Any]] = []
      var lastImage: CGImage?
      var lastTime = -Double.infinity
      var lastFrameId = -1
      var tapFrameId = -1
      var tapActualMs = -Double.infinity
      var tapImage: CGImage?
      for index in 0...Int(round((latestRequestedMs - warmStart) / 100)) {
        let requestedMs = warmStart + Double(index) * 100
        var actualTime = CMTime.zero
        let image = try generator.copyCGImage(at: CMTime(seconds: requestedMs / 1000, preferredTimescale: 60000), actualTime: &actualTime)
        let actualMs = CMTimeGetSeconds(actualTime) * 1000
        if actualMs <= lastTime { continue }
        // Do not warm with a frame later than the requested reference frame.
        guard actualMs <= latestRequestedMs + 0.1 else { throw failure("Decoded beyond requested buffer for \(queryId)") }
        var optionalBuffer: CVPixelBuffer?
        let attributes: [CFString: Any] = [kCVPixelBufferCGImageCompatibilityKey: true,
          kCVPixelBufferCGBitmapContextCompatibilityKey: true, kCVPixelBufferIOSurfacePropertiesKey: [:]]
        guard CVPixelBufferCreate(kCFAllocatorDefault, image.width, image.height, kCVPixelFormatType_32BGRA,
            attributes as CFDictionary, &optionalBuffer) == kCVReturnSuccess, let buffer = optionalBuffer else {
          throw failure("Cannot allocate frame")
        }
        context.render(CIImage(cgImage: image), to: buffer)
        lastFrameId += 1
        _ = tracker.process(pixelBuffer: buffer, orientation: .up, frameId: lastFrameId, hostTimeMs: actualMs)
        samples.append(["frameId": lastFrameId, "requestedVideoMs": requestedMs, "actualVideoMs": actualMs])
        lastTime = actualMs; lastImage = image
        if abs(requestedMs-referenceMs) < 0.1 {
          tapFrameId=lastFrameId;tapActualMs=actualMs;tapImage=image
        }
      }
      guard samples.count >= 3, let image = lastImage, let originalTapImage = tapImage,
        tapFrameId >= 2, abs(tapActualMs-referenceMs) <= 60, abs(lastTime-latestRequestedMs) <= 60 else {
        throw failure("Insufficient actual warm frames for \(queryId)")
      }
      var row: [String: Any] = ["id": queryId, "referenceTimestampMs": referenceMs,
        "actualVideoMs": tapActualMs, "tap": tap, "frameId": tapFrameId,
        "latestFrameId": lastFrameId, "latestVideoMs": lastTime, "requestedDelayMs": delayMs,
        "frameWidth": image.width, "frameHeight": image.height, "warmFrames": samples,
        "manualSeedSupplied": false]
      let before = ProcessInfo.processInfo.systemUptime
      do {
        row["live"] = try tracker.scan(requestId: queryId, frameId: tapFrameId,
          tap: PawsTargetPoint(x: tap["x"]!, y: tap["y"]!), hostTimeMs: lastTime)
      } catch { row["liveError"] = String(describing: error) }
      row["liveDiagnostic"] = tracker.lastScanDiagnostic as Any? ?? NSNull()
      row["liveProcessingMs"] = (ProcessInfo.processInfo.systemUptime-before)*1000
      let beforeBaseline = ProcessInfo.processInfo.systemUptime
      do { row["baseline"] = try baseline(image: originalTapImage, tap: tap, timestampMs: tapActualMs) }
      catch { row["baselineError"] = String(describing: error) }
      row["baselineProcessingMs"] = (ProcessInfo.processInfo.systemUptime-beforeBaseline)*1000
      rows.append(row)
    }
    let output: [String: Any] = ["version": 1, "kind": "production-live-mat-scan-replay", "platform": "macOS",
      "osVersion": ProcessInfo.processInfo.operatingSystemVersionString, "queries": rows,
      "limitation": "Annotation-centroid taps on stored real frames; no iPhone capture or end-to-end tap latency validation."]
    try JSONSerialization.data(withJSONObject: output, options: [.prettyPrinted,.sortedKeys])
      .write(to: URL(fileURLWithPath: CommandLine.arguments[3]))
    print("{\"status\":\"scanned\",\"queryCount\":\(rows.count)}")
  }

  // Exact previous rectangle settings and post-filters, isolated from old recording UX.
  // Source: modules/paws-pose/ios/TargetRectangleDetector.swift (hash audited in runner).
  static func baseline(image: CGImage, tap: [String: Double], timestampMs: Double) throws -> [String: Any] {
    let request = VNDetectRectanglesRequest()
    request.revision = VNDetectRectanglesRequestRevision1
    request.maximumObservations = 12
    request.minimumConfidence = 0.55
    request.minimumAspectRatio = 0.15
    request.maximumAspectRatio = 1
    request.minimumSize = 0.06
    request.quadratureTolerance = 35
    try VNImageRequestHandler(cgImage: image, orientation: .up).perform([request])
    let rectangles: [(points: [CGPoint], confidence: Float)] = (request.results ?? []).compactMap { result in
      let points = [result.topLeft,result.topRight,result.bottomRight,result.bottomLeft]
        .map { CGPoint(x: $0.x,y: 1-$0.y) }
      guard points.allSatisfy({ $0.x.isFinite && $0.y.isFinite && (0...1).contains($0.x) && (0...1).contains($0.y) }),
        area(points) >= 0.0025,
        (0..<4).allSatisfy({ hypot(points[$0].x-points[($0+1)%4].x, points[$0].y-points[($0+1)%4].y) >= 0.02 }) else { return nil }
      return (points,result.confidence)
    }.sorted { area($0.points) < area($1.points) }
    let point = CGPoint(x: tap["x"]!,y: tap["y"]!)
    let selected = rectangles.firstIndex { contains(point,$0.points) }
    return ["version":1,"source":"old-single-frame-rectangle-heuristic", "timestampMs":timestampMs,
      "frameWidth":image.width,"frameHeight":image.height,
      "candidates":rectangles.map { item in ["corners":item.points.map { ["x":Double($0.x),"y":Double($0.y)] },"confidence":Double(item.confidence)] as [String:Any] },
      "selectedIndex": selected.map { $0 as Any } ?? NSNull()]
  }
  static func area(_ p: [CGPoint]) -> CGFloat {
    abs((0..<4).reduce(CGFloat.zero) { sum,i in sum+p[i].x*p[(i+1)%4].y-p[(i+1)%4].x*p[i].y })/2
  }
  static func contains(_ point: CGPoint,_ p: [CGPoint]) -> Bool {
    let turns=(0..<4).map { i in let a=p[i],b=p[(i+1)%4]; return (b.x-a.x)*(point.y-a.y)-(b.y-a.y)*(point.x-a.x) }
    return turns.allSatisfy { $0 >= -0.000001 } || turns.allSatisfy { $0 <= 0.000001 }
  }
  static func failure(_ message: String) -> NSError { NSError(domain:"AutoMatReplay",code:1,userInfo:[NSLocalizedDescriptionKey:message]) }
}
