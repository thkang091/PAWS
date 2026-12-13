# iOS development build 7 — native preflight

Read-only source and host review on 2026-11-11. No remote build, upload, app installation, credential access or device control was performed by this reviewer. The only written file is this report.

## Source findings

No definite Swift syntax or native/JS wiring defect was found in the inspected changes. This is not an iOS compilation result: the new camera orientation code still needs the build 7 Xcode compile and physical-device execution.

- `TargetRectangleDetector.swift` is byte-identical to the detector that compiled and returned schema-valid output for all nine approved macOS smoke inputs. SHA256: `8986c443bfd5fa42730ab4a9a5055084b444ce9e7fc58097759e7bb577d7bb92`. The [preserved report](../solo-games-2026-11-11/native-target-scan/native-target-scan.json) explicitly has `accuracyMeasured: false`. This checks the detector's Swift/AVFoundation/Vision path, not Expo registration, iPhone preview alignment or rectangle accuracy.
- `PawsPoseModule` exposes `isTargetScanSupported` and `detectTargetFromVideo`; the latter validates its input shape and dispatches local-file detection off the main thread. The JS method names match. `PawsPose.podspec` includes all Swift files and links AVFoundation/Vision/CoreImage/UIKit; `expo-module.config.json` registers `PawsPoseModule`. Hold extraction remains gated to iOS 17+.
- `CameraVideoRecordingDelegate` and its sole `CameraView` implementation declare the same `@MainActor throws -> AVCaptureVideoOrientation?` method. The recording path uses `try await`. For `pawsPoseEnabled`, the returned value is the actual preview connection's orientation; missing/unsupported orientation rejects capture instead of reverting to a different coordinate system. Other camera consumers retain their prior orientation branch.
- `ExpoCamera.pawsFixedPreviewOrientationVersion` is exported as `1`. `SoloCameraSurface` checks this together with the pose capability, and its `record()` independently rejects fixed-target capture without the capability or enabled pose output. `SoloVerifiedCameraScreen` gates both target-game support and scan availability with it. The web export is false. Consequently the older build 6 cannot start unsafe fixed-target rounds; it needs the updated native application.
- The current camera patch SHA256 is `57fe0f3f7795b81e9d3b437ceb2cde64cabdb5a9021083db0fe1025fdccb15ee`. The preceding targeted check applied all 11 patch entries to the clean package baseline and matched installed source. Typecheck also passed. Patch replay is not an iOS compiler test.
- Frozen `HoldPoseExtractor.swift` remains SHA256 `89e0147d6960f20ecaf0896b571b33827f5432ef9e979f9695811f3cd5ffc85b`.

The legacy header comment in `PawsPoseModule.swift` still mentions an automatic upload fallback. The inspected new Solo review/module paths perform local checks and do not implement that fallback. This is stale documentation, not an observed upload path.

## Current Windows test capability

Fresh read-only checks found Microsoft Windows 11 Home, zero presently enumerated Apple/iPhone/iPad USB/mobile devices, no Apple Mobile Device or Bonjour services, and no Apple Appx packages. No raw device identifiers or provisioning contents were emitted.

None of `xcrun`, `xcodebuild`, `simctl`, `devicectl`, `idevice_id`, `ideviceinfo`, `ios-deploy`, or `pymobiledevice3` was on PATH. The Python `pymobiledevice3` module was also absent. There is no locally available iOS simulator or attached-device test route established by these checks. Installing a build or exercising its actual camera therefore remains a physical-device/user step; browser fixtures cannot substitute for it.

## IPA inspection after build completion

Reuse `scripts/verify-ios-frameworks.py` to inspect required Mach-O `@rpath` dependencies and require a nonempty embedded `ExpoModulesJSI.framework`. The existing `.expo/longest-hold-qa/verify-ipa.py` can compare build 7 against `.expo/build-6.ipa` using `--expected-build 7`; it emits device counts/equality only and keeps UDIDs/certificates out of output. Its existing marker list predates the target scanner and must be supplemented for build 7.

Expected exported native marker strings:

| Area | Required marker candidates |
| --- | --- |
| Existing pose/capture contract | `PawsPoseModule`, `isHoldSupported`, `extractHoldFromVideo`, `pawsPoseVersion`, `getPawsRecordingTime`, `onPawsPoseUpdate`, `onPawsRecordingStarted` |
| New target bridge | `isTargetScanSupported`, `detectTargetFromVideo` |
| Corrected coordinate contract | `pawsFixedPreviewOrientationVersion` |

Also inspect `TargetRectangleDetector`, `apple-vision-rectangles-v1`, and `pawsFixedPreviewOrientation` as supporting markers; internal Swift names may be optimized or stripped, so absence needs investigation rather than an unsupported conclusion. Exported registration-name inclusion proves neither the capability's runtime value nor the method's behavior.

Check IPA hash/size, `CFBundleVersion == 7`, expected PAWS bundle ID, physical `iphoneos` platform/arm64 binary, camera and microphone usage strings, PAWS URL scheme, unexpired provisioning profile, and inclusion of the previously registered device set. Report profile expiry and counts without UDIDs. Windows plist extraction does not cryptographically validate CMS or code signing. Inspect an embedded JS bundle only if one exists; a development client may load current JavaScript from Metro.

## Remaining device checks

After installation, confirm launch and the runtime fixed-orientation capability. With a steady phone, test a target scan/manual adjustment and short recorded round in portrait and with the device physically rotated before selecting the target; the preview boundary and reviewed movie must correspond. Check cancel/background cleanup, video playback, and a no-dog/unclear result without a saved score. Keep the phone fixed after target lock. Real-dog action/pose accuracy and live camera performance remain separate tests; neither native marker presence nor the macOS smoke run establishes them.
