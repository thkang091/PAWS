# Solo mat outline

Spot Sprint and Red Light, Green Light, before the round starts:

1. The player drags a box over the mat (`SoloMatSelector.tsx`). A drag moves it, a corner resizes it, a tap elsewhere brings it there.
2. The camera's newest frame and the box go to EdgeTAM on the phone. `soloMatOutline.ts` turns the returned mask into an outline and four corners, or rejects it. The phone keeps retrying while no outline is accepted.
3. **Lock target** confirms the outline. If none was accepted, it confirms the box itself, so the game never waits for the model.
4. The existing corner tracker follows the mat. The outline moves with its four corners.

Scoring is unchanged: the server still receives four corners, and the recorded-frame confirmation still applies.

## Parts

- Model: `modules/paws-pose/ios/Resources/PawsMatOutline.bundle` (about 22 MB, Apache 2.0, licence included). `scripts/mat-outline/export_edgetam_box.py` recreates it. The phone compiles it on first use and caches the result.
- Native: `PawsMatSegmenter.swift` and `scanPawsMat` in `patches/expo-camera+56.0.8.patch`. The model loads with target tracking and is freed when recording starts.
- `ExpoCamera.pawsMatScanVersion` is 1 only when the bundle is inside the app. Otherwise the older `SoloTargetSelector` appears.

## What has been checked

- The exported network was run in PyTorch on the ten labelled mat frames plus empty floor. Automatic mixed 16-bit precision gave at least 0.95 mask agreement.
- Masks from those runs are test fixtures. A box far larger than the mat usually scores too low and keeps the box.
- An outline can still be accepted around something that is not a mat. The player confirms what is drawn.

**Not checked:** Swift compilation, Core ML output, speed, heat and first-load time on an iPhone. This work was done without a Mac. In the first build, confirm that `PawsMatOutline.bundle` is in the IPA.
