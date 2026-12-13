# iOS development build 9

Build **9 / 1.0.0** finished at `2026-11-13T10:05:27.488Z`. This is an internal development client in the existing tminjae1124 / paws project, not an App Store submission or OTA update.

[Install build 9](https://expo.dev/accounts/tminjae1124/projects/paws/builds/d6f15c3d-a65c-4692-8045-000ed945a082) · [Installation QR](install-qr.png) · [Development-server QR](server-qr.png)

Install over the existing PAWS app, then scan the separate server QR. The HTTPS tunnel must remain running on this PC.

## What changed

- The four Solo games can record, review, and save local unverified play records without the posture judge.
- Native recording clock/start events no longer require pose analysis.
- Fixed target recording orientation has its own opt-in, preserving alignment with the preview without activating pose inference.
- The native dog rectangle tracker can stay attached through recording; its display has no Dog label.
- The previous build 8 camera focus fix remains included.

## Verification

- Archive inspected before submission: 983 files, 48 required source files matched, zero forbidden files and zero private video corpus matches.
- Downloaded IPA: 39,850,883 bytes; SHA-256 `7fc749174eed0aabdc46548c3033e83f3d2b8ac6ca4dd0ac980e4f3e8f58af81`.
- IPA verification passed: `com.tminjae1124.paws`, build 9, iOS minimum 16.4, 18 binaries, 67 required framework references, previous registered device/signing identity retained.
- Native markers for independent recording, fixed orientation, continued rectangle tracking, and focus diagnostics are present in the executable.
- EAS logs completed with zero detected compiler errors. Native CameraSessionManager compilation is logged.
- Latest iOS HTTPS manifest and JS bundle both returned 200. The bundle contains the new capture and local-record code.
- Both QR codes were generated and decoded back to the exact intended destination.
- A final JavaScript-only SVG accessibility attribute fix was made after archive submission. It is in the currently served Metro bundle; native patch is identical to the submitted archive. See source-after-build.json.

**No physical iPhone run is claimed.** Permission prompts, near/far optical focus, live dog tracking while filming, actual video playback and document persistence across app restarts still require the device. A dog is not required to exercise the unscored full-round capture/review/save flow.

## Device test

1. Install build 9 using the installation QR, then connect using the server QR.
2. Open Solo, choose one of the four games, read its rules, then Set up camera.
3. For Hold choose Sit/Down; for Combo choose three tricks; for Spot/Red-Green mark and lock a mat/finish area.
4. Start round. Let Ready finish and the 20-second countdown reach zero.
5. Review the actual video, tap Save play record, then reopen it from Solo → Play records.
6. Repeat a round and press Stop recording early: it should return to rules and leave no new review/history entry.

[Game implementation and render QA](../solo-play-flow-2026-11-13/README.md)

Evidence: [archive](archive-inspection.json), [artifact](build-result.json), [IPA audit](ipa-audit.json), [server](development-server.json), [QR verification](qr-verification.json), [post-build JS change](source-after-build.json).
