# Singleplayer Gemini integration — 2026-11-14

## Implemented path

The active Singleplayer route now preserves settings → preparation → countdown → 20-second capture → review, then performs **Verify & save → authenticated video upload → Gemini observations → deterministic game rules → local video/result history**. It covers all four enabled games. Paws Says remains outside this scope.

| Game | Conditions evaluated from the video |
| --- | --- |
| Longest Sit / Down | First confirmed stationary hold in the chosen posture; minimum 600 ms; a confirmed 300 ms break ends it. Unknown intervals are not silently bridged. |
| Trick Combo | Three selected poses in order; each needs 400 ms stable evidence. Adjacent repeated choices are invalid; A–B–A is allowed. A sustained wrong next pose fails the sequence; extended ambiguity is unclear. |
| Spot Sprint | Longest continuous interval with all four visible paws inside the same physical target. Requires at least 400 ms; hidden paws/target loss split the interval. |
| Red Light / Green Light | Starts outside, makes visible progress on green, completes a red stop, and reaches the target on green. Uses the recorded cue clock, 3 s green / 2 s red and 400 ms reaction grace. Phone movement is not dog movement. |

All rules account for reported boundary uncertainty (minimum 125 ms); excessive uncertainty does not earn a score. A verified hold that ends at an observation boundary is displayed as an “at least” duration. `unclear`, `not_performed` and provider failures are different outcomes.

Spot/RGL add a confirmation step on an actual recorded frame before submission. The user adjusts the physical mat/finish region on that frame; Gemini must recognize the same target as the phone moves. Preview coordinates alone are insufficient. No hidden paws or joint coordinates are invented.

## Architecture and security boundaries

- Shared pure contract/rules: `supabase/functions/_shared/solo-video.ts`, exported to the app by `src/features/dog-perception/video.ts`.
- Server: `supabase/functions/verify-solo-video/`. Validates the JWT and caller-owned dog, bounded multipart/video container and full-round duration. Calls `gemini-4-hydrogen` using a server secret, static 8 FPS, high thinking, structured output, `store: false` and no automatic retry.
- Client: `soloVideoVerification.ts` uploads the actual camera file with the signed-in session. `videoReceipt.ts` validates identity/configuration/evidence and recomputes the score. A locally fabricated or historical receipt cannot authorize a new verified save.
- Active UI: `SoloPlayReviewScreen`, `SoloReviewTarget`, `SoloPlayHistoryScreen`. History includes verdict, time, explanation and observed segment timeline. Existing unverified records retain their original status.
- Cancellation/account/dog/recording changes prevent an outdated result from being committed. A failed local save reuses the accepted receipt instead of paying for another check.
- Video and results are saved locally. The endpoint does not add videos/results to Supabase Storage or the database. Camera audio may be included in the submitted file; the model is told to ignore it. The product explicitly tells the user that submitting sends the video to Gemini.
- Per-process concurrency/rate brakes and client deduplication are implemented. They are not durable cross-instance quotas or an anti-cheat proof. These results do not authorize ranked rewards.

## Deployment and validation

Project: PAWS / `ytitmpodghiehzlmrhte`. Endpoint: `verify-solo-video`, JWT verification enabled. Existing training/reward functions and database schema are unchanged by this integration.

The first live attempt is retained in this directory. Invalid JWT returned 401; an authenticated request for a different dog returned 403; the real-video request returned 503 `provider_unavailable` after 23.81 s. The production client parser rejected that error response and produced no assessment or score (`client-replay.json`). Its upstream error cause was not logged in version 1 and is **unconfirmed**.

Before the second attempt, provider-only array bounds were removed from the JSON schema while preserving the local 1–512 segment validator. Google documents that array bounds duplicate schema states and can overflow the structured-output state limit: [official schema-complexity guidance](https://aistudio.google.com/docs/structured-output#simplifying-complex-schemas). Sanitized internal error logging was added (request ID, HTTP status and allowlisted Google status only; no raw message/body/keys).

Attempt 2 returned HTTP 200 in 42.79 s (server/provider 42.511 s), and the exact response passed the production client receipt validator and shared score recomputation. Its actual outcome was **unclear / no score**: all 19 segments reported `dogCount: null` because the prompt did not define whether to count distant background animals. The target itself was reported unambiguous. Raw posture labels matched 115 of 122 clear reference samples (7 unknown, 0 wrong); the single-dog gate nevertheless rejected all of them. See `../solo-gemini-integration-2026-11-14-attempt2/client-replay.json` and `posture-comparison.json`. These observations motivated a contract correction; they were not altered to obtain a score.

Prompt `dog-video-v2` explicitly counts plausible participating dogs in the same physical play area. Only visually separate, irrelevant background animals may be excluded. A smaller or more distant plausible competitor must still count; the model cannot switch to the closest/largest dog. The existing `dogCount === 1`, identity, unknown-posture and timing guards are unchanged. Historical v1 receipts retain their version and verdict; new network responses must use the current prompt.

Attempt 3 used v2 and received an upstream HTTP 503 in 1.77 s. Sanitized server logs confirmed HTTP 503 / Google status UNKNOWN. No result was awarded. One explicit retry was made in a separate attempt 4 directory after waiting; no automatic retry or model-verdict reroll was used.

**Attempt 4 succeeded with the final v2 prompt:** HTTP 200 in **44.55 s**, server/provider **44.173 s**. Longest Sit was **verified: 2,750 ms**, conservatively scored over 1,875–4,625 ms, ending on a sustained posture change. Reported timing uncertainty was 125 ms; this is a model/rule estimate, not independently established measurement precision. Request ID: `20860599-230a-4882-a92c-b75d5f4189ed`. Usage: 13,919 input / 2,793 output / 5,258 thought tokens, 21,970 total. The original response, transport timings, context and audit are under `../solo-gemini-integration-2026-11-14-attempt4/`.

The **actual final response** passed `acceptSoloVideoResponse`; its shared-rule recomputation exactly matched the server score, and the accepted receipt was immutable. `attempt4/client-replay.json` records source/input hashes. Offline comparison of these actual labels against the previously frozen, single-reviewer reference found **119/122 clear samples matching (97.54%), 0 wrong and 3 unknown**. Sit: 50/50; Down: 11/12; Stand: 58/60. Of 28 reference-ambiguous samples, Gemini asserted a posture in 12 and abstained in 16; these are not adjudicated model errors. This clip was used to debug the prompt, so the figure is a development diagnostic, not independent accuracy or release acceptance.

Final code validation:

- `npm run typecheck`: passed.
- `npm test -- --runInBand solo longestHold longestPose dogPerception holdCaptureContract holdValidation`: **26 suites / 609 tests passed**.
- `npx expo export --platform ios --output-dir .expo/solo-gemini-export-final`: passed, 5,996 modules; this is a JavaScript/Hermes export, not an installed-device test.
- `git diff --check`: passed (existing line-ending warnings remain).
- Server deployment: `verify-solo-video` version 3, ACTIVE, `verify_jwt: true`; prompt `dog-video-v2`, rules `solo-gemini-v1`.

The four live attempts each used an isolated marked anonymous account/test dog and global sign-out. Caller-scoped dog deletion was denied by the existing RLS policy. A narrowly guarded cleanup SQL is prepared in `../solo-gemini-integration-2026-11-14-attempt4/cleanup-four-attempts-reviewed.sql`; deletion awaits the Supabase confirmation requested from the user. Exact UUIDs, marker/run IDs, creation times and dog ownership were independently read back in `fixture-ownership-readonly.json`. No real user account or dog is in its scope.

## Evidence scope

The live diagnostic uses the existing public, continuous 20-second frontal handheld clip, SHA-256 `ca9ebf724c0691e876ea47b30f70cc1311a4f192839680e1b3518b93cf78565a`, 480×360, 1,543,134 bytes. [Source](https://www.youtube.com/watch?v=pdqJVH5QIds&t=131): 131–151 s; audio removed previously. The angle is visually estimated at 0–30°, not measured. This is the same consumed exploratory clip used earlier, not a heldout accuracy benchmark.

The diagnostic passes through real authentication, ownership, multipart upload, the deployed server and Gemini. It does **not** test physical iPhone recording, thumbnail/drag interactions, native upload callbacks, or an app-installed end-to-end session. Cue time zero is supplied for the diagnostic replay; it is not evidence of an app-generated capture clock.

Positive full-video acceptance for Combo, Spot and Red/Green and measured frontal 0–60° coverage remain unestablished. Synthetic tests establish software behavior, not animal-recognition accuracy. The earlier 93.44% posture comparison is not reused as an accuracy claim for this new prompt/rules path.
