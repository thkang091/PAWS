# PAWS build 7 and game test report

Build 7 completed on **2026-11-11 21:19 America/Chicago**.
[Internal installation page](https://expo.dev/accounts/tminjae1124/projects/paws/builds/a888f09f-7564-4ef2-b7f5-dbdc685c8984).

1. Scan [install-qr.png](install-qr.png) on the previously registered iPhone and install over PAWS.
2. Scan [server-qr.png](server-qr.png) to open the current app in the installed development client.
3. Sign in, select the intended dog, then open Game → Solo. Automatic checks require iOS 17+.

The two QR images have different purposes and both passed decode-back verification.
The HTTPS Metro server must remain running; its manifest and actual iOS bundle returned HTTP 200.
The native development IPA contains no embedded gameplay JS bundle, as expected for this client.

## What passed

- iOS archive/build and IPA integrity inspection: 39,845,908 bytes; version 1.0.0 build 7.
- Same registered iPhone and app/team identity as build 6; profile not expired.
- 18 binaries / 67 required framework references; arm64, Expo development launcher and all ten required PAWS native markers present.
- Target scanner and preview/movie orientation capability compiled and included.
- TypeScript and 17 Jest suites / **333 tests** passed. Tests include a new capture→metadata→verifier→save/reload chain with injected clock latency and write failure.
- Previously measured separate-process file persistence: three new games / 12 processes / 45 checks passed.
- Game main/layout/token baseline remains unchanged. No staged changes or Git history changes.

## What did not pass or remains untested

- Independent posture recognition failed: both normal Sit/Down reserve videos missed, one walking negative received no score, all three abstained. Only 1/45 reserve frames received a known posture.
- The new three games' positive complete gameplay was tested with synthetic observations, not real-dog full rounds. Limited real native-input negative replay is listed separately.
- No physical iPhone was connected to this Windows host. App launch, actual capture/preview alignment, physical rotation, native timing/performance and AsyncStorage behavior have not been tested here.
- A successful native build does not change the measured AI recognition failure.

## Evidence

- [Game-by-game test methods, scores and differences](game-test-comparison.md)
- [iPhone execution plan](iphone-test-plan.md)
- [Build result](build-result.json), [IPA audit](ipa-audit.json), [HTTPS server](development-server.json)
- [All 333 test results](jest-game-final.json), [QR verification](qr-verification.json)
- [Native preflight and host limitations](native-preflight.md)

Only the authorized internal development build was uploaded. Validation videos, environment files and signing files were excluded from the app-source archive. No commit, push, merge, App Store submission, production deployment or OTA update was performed.
