# Duel turn-based redesign · 2026-11-14

## User direction

Make the next action obvious. Use the current Singleplayer full-screen camera with instruction and scoreboard overlays. Replace simultaneous recording and repeated review/continue screens with visible interaction between two participants. Keep AI verification disconnected but provide an implementation boundary and explicit development controls. Rock, Paper, Woof remains paused.

## Local reference review

Reviewed `C:/Users/Minjae/Desktop/drinking-game-app` read-only. The useful reference is the turn structure and role-specific feedback, not its neon visual style.

| Reference | Observed behavior | PAWS application |
| --- | --- | --- |
| Animal Jukebox | Matchup → preparation → performer A → switch → performer B → voting → result. The primary message distinguishes the local performer from the observer. | Make the current performer, immediate instruction and next participant readable at a glance. Give handoff its own explicit state. |
| Cleopatra | Device check → order reveal → turn countdown → recording → judging → brief turn result → next participant. The previous successful performance supplies the next target. | Preserve the camera surface while the overlay explains turn ownership, target and handoff. Separate technical interruption from an unsuccessful performance. |
| Cleopatra capture | Only the active participant captures audio; everyone observes the same live progress. | Scope capture and actions to the current participant. An observer gets a useful spectator state rather than disabled controls. |
| Cleopatra submission validation | Validates round, turn, performer, duplicate submission and deadline before applying a result. | Bind every dev/AI outcome to a specific attempt and apply it once. |

Exact implementation references:

- `C:/Users/Minjae/Desktop/drinking-game-app/src/app/games/animal-jukebox.tsx:185` — shared phase timeline.
- `C:/Users/Minjae/Desktop/drinking-game-app/src/app/games/animal-jukebox.tsx:223` — performer/observer labels, switch and voting states.
- `C:/Users/Minjae/Desktop/drinking-game-app/src/games/animal-jukebox/types.ts:4` — phase union.
- `C:/Users/Minjae/Desktop/drinking-game-app/src/app/games/cleopatra.tsx:101` — turn ID, owner, target and deadlines.
- `C:/Users/Minjae/Desktop/drinking-game-app/src/app/games/cleopatra.tsx:119` — outcome resolution and next participant.
- `C:/Users/Minjae/Desktop/drinking-game-app/src/app/games/cleopatra.tsx:304` — current-participant capture gate.
- `C:/Users/Minjae/Desktop/drinking-game-app/src/app/games/cleopatra.tsx:351` — order, countdown, instruction and spectator UI.
- `C:/Users/Minjae/Desktop/drinking-game-app/src/games/cleopatra/rules.ts:5` — submission validation.

The reference transport is mainly host-owned React state and Supabase Broadcast events. Reconnection resends device readiness but does not provide a complete durable match/turn snapshot. PAWS should retain its database-authoritative RPC, revision and recovery model rather than copy this limitation.

## Before / intended after

Before: stacked setup cards → camera inside a card → both record for the same fixed window → each reviews a file → both finish → both continue. Turn ownership is absent, camera competes with explanation, and waiting often means a disabled primary button.

After: game setup → clear turn handoff → active camera with one immediate instruction → explicit dev judgment → concise turn result and scoreboard update → the other participant's turn → next shared stage or final result. The camera remains the main surface; participant positions and score placement stay stable.

The visual hierarchy is current participant first, task second, next action third. During the other participant's turn the main message names that participant and explains what the local user should do. Technical errors and reconnection pause progress without assigning a failure.

## Unslop audit targets

- Remove repeated instructions and development disclaimers from the primary action area; retain one clear development-mode marker and explicit dev result labeling.
- Replace the stacked card layout and oversized camera placeholder with a camera-led composition and safe-area overlays.
- Preserve PAWS typography, warm neutral surfaces and one action accent; do not copy the reference app's neon glow, uppercase shouting or emoji hierarchy.
- Keep participant and score locations stable across setup, active turn, handoff and result states.
- Use movement only to explain countdown, handoff, result and confirmation-sheet entry; no decorative looping animation.

The [Unslop skill](C:/Users/Minjae/.codex/skills/unslop/SKILL.md) is by Damir Sokolovsky / [@heydamir](https://x.com/heydamir), licensed CC BY 4.0. Completed visual passes and their device-verification limits are recorded below.

## Validation criteria

- The inactive participant cannot start, finish or judge the active turn.
- Wrong-room, wrong-user, duplicate and stale-turn responses cannot replace current state or award points twice.
- Countdown/progress derives from shared server deadlines, and reconnect restores current turn ownership.
- Dev input and future AI input use an explicit result source; dev scores never claim AI validation.
- Camera/microphone/network interruption cannot become a performance failure.
- Paused Rock, Paper, Woof remains unavailable.
- Verify active-player, observer, handoff, judging, result, interruption and small-screen layouts in the actual app.

Implementation decisions, exact game settings and verification results follow below.

## Client contract verification

`npx jest --runInBand --runTestsByPath src/__tests__/duelTurn.test.ts` passed **57 tests** on 2026-11-14. Coverage includes account/room/turn identity, three active games and paused-game exclusion, shared deadlines, current-participant eligibility, explicit development-result input bounds, development-only score provenance, active-versus-observer interruption, command cue contents, final ties, late replies from earlier turns and retired matches, RPC request metadata and caller cancellation.

These tests exercise pure logic and the client API boundary. They do not claim that native camera capture, real two-device networking, backend authorization or final rendered UI has been verified.

## Implemented flow

The live Duel route now opens `DuelTurnScreen`. It reuses the native `SoloCameraSurface` as the full-screen background, with fixed participant/score positions, the current instruction above the open camera area, and one primary action near the bottom. Setup and dev judgment controls use the existing rising `PlayroomSheet`. The web build displays an honest camera-on-iPhone hint rather than a substitute feed.

The shared flow is **setup → handoff → 3-second countdown → playing → dev judgment → turn result → handoff**, ending in a development-only final score. Both participants ready up for setup; only the active participant starts, submits the result, passes the turn or retries an interrupted attempt. The other participant sees whom to watch and whether they are next. A 20-second attempt deadline moves to judgment without inventing success or failure.

| Game | Implemented shared stages | Development input |
| --- | --- | --- |
| One More / 하나 더! | Five rounds, with the same sequence for both participants; one move is added after each pair of turns. Ten turns total. | Pass or miss; successful turns add one simulated point. |
| Just Right / 딱 맞춰! | A shared Sit/Down pose and targets of 3, 5 and 7 seconds. Six turns total. The target stays visible while playing; the elapsed clock is hidden. | Explicit measured duration or miss. The server computes timing error and simulated points. |
| Pawrange / 포오렌지 | The host records three agreed, light toys from smaller to larger. Both participants attempt the same toy before advancing. Six turns total. | Pass or miss; successful turns add one simulated point. |
| Rock, Paper, Woof / 가위바위멍 | Remains paused and unavailable for a new match. | None. |

The existing Supabase project remains the authority for match, attempt, turn owner, deadlines, scores and revision. UI requests bind to an expected turn ID. Repeated dev submissions retain the same request ID; earlier-turn replies and retired-match replies cannot overwrite current state. The active participant going to the background interrupts the attempt; an observer going to the background does not interrupt the other participant. Confirmed exit awaits the bounded room-reset operation before navigation, and the return marker suppresses accidental automatic re-entry while the lobby restores or retries the reset. An ended room has a distinct return-to-room state instead of offering an invalid retry.

## AI integration boundary

`duelTurnVerdict.ts` defines `DuelOutcomeProvider.evaluate(context, evidence, signal)` and separate judgment/context/evidence types. **No provider is instantiated or running.** The current route does not record or upload a video, run a model or generate an automatic verdict; native pose/tracking flags are off for this surface. Future AI work must supply real evidence and an implementation, then add a separately authorized server ingestion path. The current server accepts explicit development outcomes only, calculates points itself, and marks every snapshot `verificationMode: development` and `competitive: false`. These are not official scores, rewards or an AI-verified winner.

## Final Unslop pass

Direction: retain PAWS's warm, playful character, with the real camera/dog as the main visual and the existing yellow accent identifying the current turn and handoff action. The [Unslop skill](C:/Users/Minjae/.codex/skills/unslop/SKILL.md), by Damir Sokolovsky / [@heydamir](https://x.com/heydamir), is credited under CC BY 4.0.

1. **Spacing:** safe-area chrome, an open camera center and thumb-level action on the existing spacing scale. The timing input can shrink on narrow sheets.
2. **Color:** dark neutral camera scrims, white/muted text and the existing PAWS yellow; no glow or decorative color gradients.
3. **Icons:** existing Phosphor back, camera flip, arrow and camera icons; no decorative emoji hierarchy.
4. **Copy:** imperative game cues and performer/observer-specific next steps. Removed duplicate turn/dev labels; even-turn handoffs do not promise the same challenge. Just Right keeps its fixed target visible.
5. **Typography:** existing family, restrained weights, responsive cue sizes and tabular scores, countdown and timing values.
6. **Layout:** stable two-participant strip, full-screen native camera, one main action and sheets for secondary controls. The final panel does not repeat the scoreboard.
7. **Details:** a clear active-turn marker, quiet metadata and usable touch targets. Pending dev results retain their identity and block conflicting submissions; late completion cannot clear a newer request.
8. **Visuals:** reuse `SoloCameraSurface` for preview only. No invented camera image, generated mascot or new decorative illustration.
9. **Motion:** reuse press feedback and rising confirmation sheets. Countdown uses the shared server deadline; no decorative animation loop.

The UI reviewer inspected setup, active-turn, observer, playing, dev-control and result renders in pass 1, then the corrected One More playing/result and Just Right dev-control renders in pass 2. Native camera behavior is not established by these web images.

## Final verification evidence

- **166/166 client tests passed across six Duel suites**, including 57 new turn-contract checks. `npx tsc --noEmit` passed. See [client check summary](qa/duel-turn-redesign-2026-11-14/client-contract-checks.json) and [Jest results](qa/duel-turn-redesign-2026-11-14/jest-final.json).
- **443 SQL assertions and 22 completed turns passed on hosted Supabase** in the existing project `ytitmpodghiehzlmrhte`, using synthetic authenticated claims. The transaction was rolled back and no smoke-test dogs remained. See [hosted check summary](qa/duel-turns-2026-11-14/hosted-checks.json). The independent PGlite run also passed, with the existing 80-check SQL regression suite passing before and after.
- **Two isolated authenticated browser sessions completed all three games against actual RPCs.** Each game's first host and guest turns exercised real UI buttons and dev-result sheets; remaining turns used actual RPCs and real server countdowns to complete all 22 turns. [Pass 2 checks](qa/duel-turn-redesign-2026-11-14/pass2/checks.json) and [screen captures](qa/duel-turn-redesign-2026-11-14/pass2) record the rendered states. The result source was explicit dev input throughout.
- **Game main was unchanged:** the game tab, tab layout, design tokens, game artwork and mode paths match their before-work hashes. See [comparison](qa/duel-turns-2026-11-14/game-main-after.json).

These checks do not constitute physical two-iPhone camera testing, native back-swipe verification, AI accuracy validation or a standalone hosted Realtime delivery test. No commit, push or application deployment was performed for this redesign. The database migration was applied to the existing PAWS Supabase project.

## Compact layout and exit follow-up

The final 360×720 render review passed for the five-move sequence, active turn, dev controls, turn result, final score, Just Right target/input and leave confirmation. Interactive control bounds were checked after sheet animations settled. Both reviewers found no clipping or overlap. The input/seconds unit fits and the five-move cue wraps while leaving the camera area open. See the `compact-*` images in [pass 2](qa/duel-turn-redesign-2026-11-14/pass2).

The [exit checks](qa/duel-turn-redesign-2026-11-14/pass2/edge-checks.json) also passed: a directly restored match can return to the lobby without bouncing back into the match; the other participant sees Back to room instead of an invalid Retry turn. A confirmed exit while offline remains in the lobby, explains the pending return, and an explicit retry after reconnection resets the room without reopening the old match. These are browser integration checks, not a native swipe test.

The final [Game main hash check](qa/duel-turn-redesign-2026-11-14/game-main-final.json) again confirms all five protected files are unchanged.

## Changed implementation files for this redesign

- `app/game/duel-match.tsx` — route to the turn-based screen.
- `src/features/game/duel/DuelTurnScreen.tsx`, `DuelTurnPanels.tsx`, `duelTurnStyles.ts` — full-screen camera composition, participant/score overlays, settings and dev controls.
- `src/features/game/duel/duelTurn.ts`, `duelTurnApi.ts`, `useDuelTurn.ts`, `duelTurnVerdict.ts` — shared contract, validated RPC snapshots, recovery, turn commands and future judgment interface.
- `src/features/game/flow/DuelLobbyPanels.tsx`, `DuelPlayroom.tsx` — three-game selection, immediate next-action copy and durable return handling.
- `src/__tests__/duelTurn.test.ts` — 57 focused client checks.
- `supabase/migrations/20261114073746_duel_turn_development_flow.sql` — private turn tables and the authenticated development turn RPC.
- `supabase/tests/duel_turn_development.cjs`, `duel_turn_development_smoke.sql`, `duel_turn_deployment_checks.sql` — SQL behavior, authorization, regression and deployment checks.

Existing Solo/native/AI work in the shared workspace was not edited by this redesign. The camera surface is imported, not modified.
