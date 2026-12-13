# Duel Live implementation — 2026-11-17

Implemented in the existing PAWS app. Game main, Solo gameplay, native Vision implementation, package configuration, remote matchmaking, and the paused Rock Paper Woof game were not changed by this work. No commit, push, hosted migration, function deployment, or paid Gemini call was performed.

## Implemented behavior

| Game | Input | Server-owned progression |
| --- | --- | --- |
| 하나 더! | Choose the move to add and ready the next turn | Repeat the chain, confirm each pose from distinct observations, append one move, then automatically pass the turn. Two alternating-start sets, maximum six moves. |
| 딱 맞춰! | Ready after seeing the target | Three distinct random targets of 3–8 seconds. Both players get the same target. Observe standing → chosen pose → release. Compare duration/error intervals; overlapping uncertainty is a tie. Hide the first record until both turns finish. |
| 포오렌지 | Verify while the dog holds an object | Capture at the button press before waiting on the network. Check mouth support and approximate absolute object-size range. Persist representative photo, description, estimate and provenance before passing the turn. Three turns per player; compare each player's largest valid estimate. |

Pawrange has no object preregistration, return zone, fetch-route check, or extra Ready/Start button. Inconclusive checks do not consume a turn; an explicit Skip records no object. S/M/L/XL are uncertain size bands, not calibrated centimeter measurements or dog-head ratios.

One More and Just Right allow preparation while watching a friend. A prepared handoff waits for the next actor's camera and Gemini connection before starting the cue. No capture is inferred from lobby readiness. Backgrounding, camera loss, canceled preparation and retired turns cannot silently leave a valid scoring attempt armed. Timing is based on capture intervals, never model response latency or the Ready button.

The same full-screen camera, two participant positions and lower action area serve all three games. The next action is stated in the instruction. A game-card tap selects and starts from the shared lobby. The existing rising leave sheet and guarded return/reset path are reused.

## Architecture and trust

- `DuelLiveScreen` coordinates the authenticated room snapshot, plain camera, HTTP commands and authenticated media socket. Local camera frames are not queued for replay across connections.
- `useDuelLive` fences old match/turn responses, refreshes server state, calibrates capture time and disarms preparation after backgrounding. Clock samples are validated independently from snapshot revision races.
- `duel-live` authenticates the user and active room participant before opening the server-owned Gemini Live connection. The Gemini key and service-role key stay on the server. App clients cannot submit AI verdicts.
- `duel-live-rules` owns rules, readiness, randomized targets, scores and handoff. `duel-live-store` uses service-only Postgres compare-and-swap commits and idempotency keys. Existing room launch, membership and dog ownership are rechecked.
- Gemini observes facts with a strict function-call contract. There is one outstanding observation window and at most one image per second. Cancellation, excessive uncertainty or missing evidence produces an inconclusive attempt rather than a fabricated failure.
- Pawrange evidence is private; only match members may request a short-lived image URL. Stored records include capture uncertainty, frame/model/prompt identifiers and limitations. Dev records remain explicitly simulated, with no fake AI model provenance.
- The camera uses existing Expo JPEG capture/getUserMedia, no microphone recording and no Apple Vision. No new native module or native build configuration was added.

## Changed application files

- `app/game/duel-match.tsx`, `app/game/duel-live-review.tsx`
- `src/features/game/duel/DuelLiveScreen.tsx`, `DuelLiveView.tsx`, `DuelLiveDevControls.tsx`
- `src/features/game/duel/duelLiveClient.ts`, `useDuelLive.ts`, `duelLivePresentation.ts`
- `src/features/game/duel/DuelLiveCamera.tsx`, `DuelLiveCamera.web.tsx`, `duelLiveCameraTypes.ts`
- `src/features/game/duel/DuelLiveReview.tsx`, `duelLiveReviewFixtures.ts` (development review only)
- `src/features/game/duel/duelFlow.ts` (Pawrange catalog description)
- `src/features/game/flow/DuelPlayroom.tsx`, `DuelLobbyPanels.tsx`
- `supabase/functions/duel-live/{index.ts,handler.ts,README.md}`
- `supabase/functions/_shared/duel-live-{contract,rules,store,gemini}.ts`
- `supabase/migrations/20261117182917_duel_live_games.sql` (filename aligned to the later hosted application version; SQL unchanged)
- `supabase/tests/duel_live_games.cjs` and the `duelLive*.test.ts` test files

The workspace already contained extensive unrelated in-progress changes. Those were preserved; this list identifies this task's implementation, not the entire working-tree diff.

## Verification

- Full existing Jest suite: **121 suites, 2,133 tests passed** before the final narrowly scoped readiness/clock additions. The final focused result is recorded in `final-checks.json`.
- Local Postgres/PGlite: **50 assertions passed**, including old lobby/turn regressions before and after the new migration, permissions, idempotency, racing initialization, stale launches and unauthorized writes. See `sql-checks.json`.
- TypeScript project check and actual Deno Edge entry check passed. Deno command: `DENO_NO_PACKAGE_JSON=1 npx --yes deno check --no-config --node-modules-dir=none --no-lock supabase/functions/duel-live/index.ts`.
- Expo development web export completed successfully. Review screenshots render the actual `DuelLiveView` with snapshots generated by the real reducer, clearly labeled Simulation. They are not separate HTML mockups and are not evidence of Gemini/device accuracy.
- Final focused Jest run: **7 suites, 112 tests passed**. Visual geometry: **48 captures passed**, including 24 with simulated iPhone safe areas; no document overflow and all enabled controls inside the viewport. See `render-checks.json`. Temporary QA browser and local QA servers were closed; the pre-existing port 8081 process was preserved.
- `game-main-checks.json` confirms unchanged SHA-256 values for Game main, tab layout, design tokens, GameArt and modePaths.

The unslop pass retained the existing PAWS type, button language and accent. It removed redundant setup actions, aligned instructions to actual state, kept camera space open, and avoided new mascots or decorative panels. React review covered hook dependencies, stale closures, capture cancellation, accessible action labels and conditional rendering.

## Deployment and device verification remaining

This is local implementation. The existing PAWS Supabase project can host it; no new project was created. To activate it, apply the new migration and deploy `duel-live` with the server's `GEMINI_API_KEY`. The endpoint manually authenticates every HTTP/WSS request, so its platform JWT precheck must be disabled as documented in the function README. Do not place Gemini or service-role keys in `EXPO_PUBLIC_*` variables.

For an isolated simulated backend, use server `DUEL_LIVE_ALLOW_DEV=true` and development app `EXPO_PUBLIC_DUEL_LIVE_MODE=dev`; match mode is locked at creation. Production defaults to AI and rejects simulated verdicts. A fresh room launch is needed when changing mode. `EXPO_PUBLIC_DUEL_LIVE_URL` is a development-only endpoint override, permitting HTTP only on supported local loopback hosts.

Before enabling for users, measure real Gemini observation latency/pose accuracy, physical-size estimates, and iPhone capture intervals with two actual devices. JPEG capture timing is a request-to-completion interval, not an exact sensor exposure timestamp. Serial Gemini responses can reduce the effective cadence below 1 FPS; Just Right conservatively rejects excessive gaps/uncertainty. Native swipe-back parity is implemented through the shared navigation guard but still requires device confirmation. Distributed billing quotas and an evidence retention/orphan-cleanup policy are also rollout work, documented in the gateway README.
