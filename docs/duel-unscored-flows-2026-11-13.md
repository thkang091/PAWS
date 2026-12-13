# Four Duel flows without AI

> Update 2026-11-14: Rock, Paper, Woof development is paused and new gameplay is disabled. The other three games remain active. See `docs/duel-three-games-2026-11-14.md` for current behavior and screenshots. The four-game verification below is the historical implementation record.

Implemented in the existing PAWS app and existing Supabase project `ytitmpodghiehzlmrhte`.

## Scope

Same place: create/join room → both ready → host chooses one of four games → game preparation → both camera-ready → shared countdown → local recording → local video review → both finish the round → both continue → next round or unscored completion → room.

| Game | Current basic-flow settings |
| --- | --- |
| 가위바위멍 / Rock, Paper, Woof | Three rounds. Privately lock Sit/Rock, Down/Paper or Stand/Scissors. Reveal choices only after both participants finish. No winner calculation. |
| 하나 더! / One More! | Five rounds. Shared sequence gains one pose per round, preserving previous moves and avoiding adjacent repeats. |
| 딱 맞춰! / Just Right! | Three rounds with 3/5/7-second targets; host selects Sit or Down. Elapsed clock is hidden during play. No hold-time judgment. |
| 포오렌지 / Pawrange | Host names three agreed objects; one object per round. No object or retrieval detection. |

These are configurable implementation defaults for testing the basic flows, not finalized competitive rules. All games currently use an 8-second preparation window and a 20-second shared recording window. Shorter actions still record through the shared endpoint.

AI recognition, correctness, scores, winners, ranking, rewards and Remote matchmaking are not connected. The server returns `verification: disabled`, `score: null`, and `winnerUserId: null`. Completion means only that a client submitted its recording metadata; it is not proof of a correct action.

## Implementation

- New route: `app/game/duel-match.tsx`.
- New UI/capture/state/API module: `src/features/game/duel/`.
- Existing room controller and lobby now accept the four canonical game IDs. Existing room creation/joining, art, tokens, buttons and confirmation sheet are reused.
- Local video review uses the actual recorded file and duration. Video stays on the phone and is removed after leaving the round; no upload or permanent video history was added.
- Native recording-start acknowledgment is required before the shared cue. Late starts, early stops, camera failure, backgrounding and identity changes interrupt rather than fabricate completion.
- Duplicate submissions, obsolete rounds and stale responses are guarded. Retry requires both participants and creates a new round attempt.
- Confirmed exit cancels local capture immediately, including offline. Shared interruption/reset is retried through the existing room recovery flow. Header/Android/native removal paths target the same lobby.
- Uses the ongoing iPhone camera surface's recording-only capability. No edits to the parallel Solo/AI implementation were made by this task.

## Supabase

Applied `20261113100206_duel_unscored_game_flows` to the existing project. Local migration filename matches the hosted version. Migration SHA-256: `82c2e5bcf26f8afd756d87ba1335b56035be36659d4aa59e9c5b378316134c0b`.

Three private RLS tables hold matches, rounds and per-participant progress. Direct client access is revoked. The public `duel_flow_action` wrapper is SECURITY INVOKER, denies the unauthenticated `anon` role and delegates to a checked internal function. Room membership, dog ownership, host-only configuration and expected round IDs are checked. Internal helpers cannot be called by client roles. Existing room revisions notify Realtime subscribers; the app also polls for recovery.

Post-application checks confirmed all grants, both triggers, RLS and the existing room Realtime publication. Advisor INFO notices for private tables without policies are intentional deny-all behavior; see [Supabase RLS advisor](https://supabase.com/docs/guides/database/database-linter?lint=0008_rls_enabled_no_policy). Existing room policies continue supporting authenticated anonymous accounts, with membership checks; this migration does not broaden them. Other project advisories were outside this change.

## Verification

- 5 Duel Jest suites: **106 tests passed**.
- Full TypeScript check passed, including the final navigation fix.
- Isolated PostgreSQL: **339 new assertions passed**, with **53 existing room assertions passing both before and after** the migration.
- Hosted SQL smoke: **182 assertions passed across all four games and 14 rounds** under synthetic authenticated identities. Transaction rolled back; follow-up query confirmed zero smoke dogs and zero persisted flow matches.
- Real app web rendering with a local SQL backend and synthetic users: all four setup screens at 390×844 and 360×720, hidden opponent choice, no horizontal overflow, real lobby selection/start, rising exit sheet and confirmed offline exit. Offline return took 94ms in this run.
- Game main: five baseline files remained byte-identical. Evidence in `docs/qa/duel-flow-2026-11-13/game-main-after.json`.

The web checks do not simulate successful native capture. Two-iPhone recording, native swipe interaction, hosted Realtime delivery and physical timing accuracy still require device validation. Updated PAWS iPhone native recording support is required; web/Android do not report a successful recording.

Screenshots and reports: `docs/qa/duel-flow-2026-11-13/`. SQL test reports: `docs/qa/duel-unscored-flows-2026-11-13/`.

No commit, push, merge or app deployment was performed.
