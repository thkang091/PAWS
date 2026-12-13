import CoreGraphics
import Foundation

// Compile this together with HoldPoseExtractorDogCrop.swift, without main.swift.
// It checks the actual Core Graphics crop operation as well as coordinate mapping;
// no animal data, Vision predictions, labels, or evaluation clips are read.
@main
enum DogCropGeometryChecks {
    static func main() throws {
        guard #available(macOS 14.0, *) else { fatalError("macOS 14 or later required") }
        var checks = 0
        func check(_ condition: Bool, _ description: String) {
            precondition(condition, description)
            checks += 1
        }
        func close(_ point: CGPoint?, _ x: CGFloat, _ y: CGFloat) -> Bool {
            guard let point else { return false }
            return abs(point.x - x) < 1e-10 && abs(point.y - y) < 1e-10
        }
        let crop = CGRect(x: 80, y: 40, width: 200, height: 100)
        check(close(HoldPoseExtractor.fullFramePoint(CGPoint(x: 0, y: 1), cropRect: crop, width: 400, height: 200), 0.2, 0.2), "Crop top-left must return the original top-left position")
        check(close(HoldPoseExtractor.fullFramePoint(CGPoint(x: 1, y: 0), cropRect: crop, width: 400, height: 200), 0.7, 0.7), "Crop bottom-right must return the original bottom-right position")
        check(close(HoldPoseExtractor.fullFramePoint(CGPoint(x: 0.5, y: 0.5), cropRect: crop, width: 400, height: 200), 0.45, 0.45), "Crop center must retain its original location")
        check(close(HoldPoseExtractor.fullFramePoint(CGPoint(x: 0.1, y: 0.8), cropRect: CGRect(x: 0, y: 0, width: 400, height: 200), width: 400, height: 200), 0.1, 0.2), "Full-image crop must only flip Vision y")
        check(HoldPoseExtractor.fullFramePoint(CGPoint(x: -0.01, y: 0.5), cropRect: crop, width: 400, height: 200) == nil, "Outside crop point must not be clamped")
        check(HoldPoseExtractor.fullFramePoint(CGPoint(x: 0.5, y: 0.5), cropRect: CGRect(x: 399, y: 0, width: 10, height: 10), width: 400, height: 200) == nil, "Outside crop rectangle must be rejected")

        let padded = HoldPoseExtractor.paddedCropRect(CGRect(x: 0.25, y: 0.25, width: 0.5, height: 0.5), width: 400, height: 200)
        check(padded == CGRect(x: 60, y: 30, width: 280, height: 140), "Detector box must be padded by 20 percent on each edge")
        let atTopLeft = HoldPoseExtractor.paddedCropRect(CGRect(x: 0, y: 0.8, width: 0.1, height: 0.2), width: 400, height: 200)
        check(atTopLeft == CGRect(x: 0, y: 0, width: 64, height: 64), "Vision upper-left box must become a clipped top-left pixel crop")
        check(HoldPoseExtractor.paddedCropRect(CGRect(x: 0.9, y: 0.5, width: 0.2, height: 0.2), width: 400, height: 200) == nil, "Out-of-image detector box must be rejected")
        check(HoldPoseExtractor.paddedCropRect(CGRect(x: 0.1, y: 0.1, width: 0, height: 0.2), width: 400, height: 200) == nil, "Empty detector box must be rejected")
        let fractional = HoldPoseExtractor.paddedCropRect(CGRect(x: 0.123, y: 0.234, width: 0.345, height: 0.456), width: 701, height: 503)
        check(fractional != nil && fractional!.minX == floor(fractional!.minX) && fractional!.minY == floor(fractional!.minY) && fractional!.width == floor(fractional!.width) && fractional!.height == floor(fractional!.height), "Crop mapping must use integral pixels")

        // A four-row bitmap has a different red value in every row and a
        // different green value in every column. Sampling a 1x1 CGImage crop
        // independently detects swapped axes or a mistaken bottom-left crop.
        var pixels: [UInt8] = []
        for row in 0..<4 {
            for column in 0..<4 { pixels += [UInt8(row * 40), UInt8(column * 40), 0, 255] }
        }
        let colorSpace = CGColorSpaceCreateDeviceRGB()
        let info = CGBitmapInfo(rawValue: CGImageAlphaInfo.premultipliedLast.rawValue | CGBitmapInfo.byteOrder32Big.rawValue)
        guard let provider = CGDataProvider(data: Data(pixels) as CFData),
              let image = CGImage(width: 4, height: 4, bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: 16,
                                  space: colorSpace, bitmapInfo: info, provider: provider, decode: nil,
                                  shouldInterpolate: false, intent: .defaultIntent),
              let onePixel = image.cropping(to: CGRect(x: 1, y: 2, width: 1, height: 1)) else {
            fatalError("Unable to construct geometry probe bitmap")
        }
        var rendered: [UInt8] = [0, 0, 0, 0]
        let drew = rendered.withUnsafeMutableBytes { buffer -> Bool in
            guard let context = CGContext(data: buffer.baseAddress, width: 1, height: 1, bitsPerComponent: 8,
                                          bytesPerRow: 4, space: colorSpace, bitmapInfo: info.rawValue) else { return false }
            context.interpolationQuality = .none
            context.setBlendMode(.copy)
            context.draw(onePixel, in: CGRect(x: 0, y: 0, width: 1, height: 1))
            return true
        }
        check(drew && rendered == [80, 40, 0, 255], "CGImage crop must select row 2 column 1 in the original pixel data")
        let data = try JSONSerialization.data(withJSONObject: ["status": "passed", "checks": checks,
            "preprocessingVersion": HoldPoseExtractor.preprocessingVersion], options: [.sortedKeys])
        print(String(data: data, encoding: .utf8)!)
    }
}
