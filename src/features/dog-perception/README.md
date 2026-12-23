# Shared dog perception

This domain supplies anatomy, posture and movement evidence. It does not own a camera, navigate or save records. Active Singleplayer video verification uses a separate semantic evidence contract from native anatomical keypoints.

**The active evaluation contract is natural handheld filming in front of the dog, with camera pitch 0–60° below horizontal. Current model/game acceptance for that contract is not established.** Follow the [active Korean protocol](../../../docs/qa/handheld-front-2026-11-12/PROTOCOL.md). Frontal yaw ±45° is an explicit operational assumption, not a user-specified angle.

## Boundaries

- `video.ts`: pure exports of the shared Gemini video evidence contract and deterministic game rules in `supabase/functions/_shared/solo-video.ts`. The server extracts visible posture, body/camera motion and physical target relations; it does not fabricate joint coordinates. Both server and client use the same rules.
- `videoReceipt.ts`: validates the authenticated server response, exact account/dog/recording configuration, evidence, and a recomputed assessment. Only a response accepted by the network client may create a newly verified local record. Historical JSON is readable but does not acquire new-save authority.
- `types.ts`: versioned 19-landmark anatomical schema; upright source-image coordinates, normalized from the top-left. Localization confidence is not posture probability.
- `provider.ts`: explicit source/schema adapters and injected `DogPoseProvider`. Missing/malformed observations do not become invented joints. Experimental payloads are rejected. Apple Vision is the current provider.
- `native.ts`: Expo runtime binding. Pure consumers/evaluators do not load Expo.
- `posture.ts`: heuristic `sit / down / stand / unknown` with diagnostic evidence. No newly trained behavior model or validated frontal classifier is claimed.
- `motion.ts`: fixed image-anchor displacement checks; cannot distinguish camera from dog movement.
- `spatial.ts`: visible paws and image position/displacement, without an established world/floor reference.

Active Singleplayer preserves settings → preparation → countdown → 20-second capture → review. `game/flow/soloVideoVerification.ts` sends the reviewed video to the authenticated `verify-solo-video` function. Longest Sit/Down requests stationary posture; Trick Combo checks the selected order; Spot Sprint checks continuous all-paw occupancy; Red Light/Green Light checks cue-aligned stops and progress to the target. Shared rules own order, dwell, uncertainty and scoring; `game/flow` owns capture, user-confirmed targets and local records.

Spot/RGL need the physical target's corners in an actual recorded frame; the camera supplies them from the tracked mat, and older app builds ask the player. Gemini must identify that same target as the phone moves. Ambiguous posture, hidden paws or an untrackable target cannot be converted into a successful score. Provider failures remain retryable errors; they are not failed dog actions. API results are not real-time capture feedback.

Live and recorded observations share normalization and posture code. Live feedback is advisory. Recorded verification, 20-second rounds, cancellation and per-dog storage remain in place; their existence is not evidence that normal handheld use succeeds.

## Native geometry limitations and remaining acceptance work

The retained native geometry path has these limitations: frontal foreshortening and occlusion can remove torso/limb evidence; image-y geometry changes with viewpoint; image displacement can confuse phone motion with dog motion; fixed image polygons can move away from the real floor target. These checks no longer decide the active Singleplayer review score. Native live feedback remains advisory.

The earlier Gemini diagnostic used one exploratory public frontal handheld clip. It is not an independent heldout benchmark, a measured 0–60° capture matrix, or positive acceptance for all four games. Physical iPhone capture/upload, recorded-frame target interaction and complete target-game videos still need device validation. See the [integration report](../../../docs/qa/solo-gemini-integration-2026-11-14/REPORT.md).

Copy asks for a natural frontal phone view, including the full body where possible. It does not make the algorithms support handheld use. Do not lower evidence thresholds, fabricate hidden joints or fill unknown intervals to improve apparent pass rates.

## Adding and evaluating a provider

1. Define an explicit source ID and anatomical/visibility/orientation/coordinate adapter to `paws-dog-anatomy-v1`. A schema string alone is insufficient; AP-10K joint names need an explicit anatomical mapping.
2. Implement `DogPoseProvider` through a platform runtime module. Games consume capabilities rather than model SDKs.
3. Freeze sources, independent source-video labels and capture evidence before inference; separate dog/source/session groups across development and heldout.
4. Evaluate the active posture × pitch × camera/dog-motion matrix, preserving unknowns and false awards. Measured/confirmed capture evidence creates acceptance candidates; visual estimates remain exploratory.
5. Validate actual phone capture, full rounds, cue timing, review and storage separately from macOS inference and Node replay.

The native dog-crop source under `scripts/hold-validation/native` remains experimental and is not installed in the app. Old side-view corpora/comparison workflows are retired from active evaluation. Their former gains do not establish the new contract.

## Record compatibility

Legacy Hold results retain `longest-hold-side-view-v4`; legacy Solo results retain `solo-evidence-v3`. Existing unverified local play records remain unverified. New Gemini receipts use `dog-video-v2` / `solo-gemini-v1`, retain the evidence and explain `verified`, `unclear` or `not_performed`. Historical `dog-video-v1` receipts remain readable without being relabeled. A model/rules version identifies the implementation, not established handheld accuracy. These local results do not authorize ranked rewards or provide server-issued anti-cheat capture proof.

## Checks

```sh
npm run typecheck
npm test -- --runInBand longestHold longestPose soloGame soloCombo soloRound dogPerception holdValidation
node scripts/hold-validation/evaluate.cjs --manifest scripts/hold-validation/data-handheld-front-v1/manifest.json --output docs/qa/handheld-front-2026-11-12/hold-replay.json
```

Use a new report path for each frozen run. See [evaluation commands/schema](../../../scripts/hold-validation/evaluate.README.md).

Synthetic fixtures test software contracts, not camera-angle accuracy. Replay is not fresh inference. The evaluator measures actual shared `sit/down/stand/unknown` frame labels. Stand frames can be negatives for a requested Sit/Down hold; this is not a successful Combo Stand round. Capture coverage always retains `acceptanceEstablished: false` and cannot replace complete game/device acceptance.

