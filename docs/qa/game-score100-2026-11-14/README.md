# Game results out of 100

The four active Solo games and three active Duel games now display scores out of 100. Solo results, saved play history and the existing Sit video test use the same conversion. Original time and success records remain visible.

## Rules

All displayed points are whole numbers, rounded down. The conversion operates on the existing validated outcome; it does not infer new actions from a camera preview.

| Game | Conversion |
| --- | --- |
| Longest Sit / Down | `floor(verifiedHoldMs * 100 / 20000)` for the first uninterrupted hold |
| Spot Sprint | `floor(verifiedZoneMs * 100 / 20000)` for the longest continuous all-paws-inside interval |
| Random Trick Combo | All 3 poses in order required; `floor((20000 - completionMs) * 100 / 18300)` |
| Red Light, Green Light | Verified red stop and green finish required; `floor((20000 - completionMs) * 100 / 14600)` |
| One More | `floor(successes * 100 / 5)` across all five turns |
| Pawrange | `floor(successes * 100 / 3)` across all three toys |
| Just Right | `floor(sumOfTimingPoints * 100 / 300)` across three turns |

The fixed speed anchors are 1,700ms for Combo (three 400ms pose confirmations and four minimum 125ms boundary margins), and 5,400ms for Red/Green (the first 5-second light cycle and 400ms finish confirmation). Scores decrease linearly from 100 at the anchor to 0 at the 20-second scale endpoint. Completion and score remain separate: a verified 20-second Combo completion can score 0. Red/Green's final green ends at 18 seconds, so its latest legal verified finish scores 13; 20 seconds is the scale endpoint, not a legal green finish.

Only an explicit `not_performed` Solo assessment receives 0. Unclear, unverified, incomplete or invalid receipts do not produce a numeric score. For example, 19,750 verified hold milliseconds scores 98; uncertain time is not added back to reach 100. The `capped` flag alone does not imply a full hold or perfect score.

Duel is still a development simulation. Both per-turn and full-match scores use `/ 100` and retain their simulated labels. In-progress match scores retain the final match denominator: one successful Pawrange turn is 33, two are 66, three are 100. Existing authoritative raw totals determine ordering when displayed integer scores tie.

## Compatibility

- Solo display conversion version: `solo-score100-v1`.
- The authenticated receipt, saved raw `scoreMs`, shared video rules, server response and existing records are unchanged. Older valid receipts are converted when displayed; older unverified records remain unscored.
- No database migration, endpoint deployment, native dependency or paid provider call is required.
- Paused Tournament and legacy sample-only screens do not receive invented verified scores.

## Real video evidence

`node scripts/hold-validation/replay-score100.mjs` replays the actual previously captured HTTP response for the 20-second Sit montage through the production receipt parser and score helper. It verifies the captured response hash and confirms the receipt is unchanged.

Result: **verified 20,000ms → 100 / 100**. See [actual-sit-score.json](actual-sit-score.json). No additional provider request was made. The source clip remains the explicitly labelled 2.5-second clip repeated eight times; this check does not establish continuous-footage AI accuracy.

## Automated validation

- Solo score, shared rules, client response, records and play integration: 146 tests passed. The final integer arithmetic change was additionally checked by rerunning all 18 score tests, including 5,800ms → 29 to prevent floating-point undercounting.
- Duel scoring and turn flow: 82 tests passed, including the two-round Pawrange progress regression.
- `npm run typecheck`: passed after all source edits.
- Browser layout at 320px and 390px: all 38 checks passed (24 Solo game/status combinations, 6 Duel final views, 8 actual preplay rule pages). Verified fixtures render 100/95/100/92 for the four Solo games; confirmed misses render 0 and unclear outcomes have no numeral. No horizontal overflow. See [browser-checks.json](browser-checks.json) and the adjacent screenshots. These are explicitly synthetic presentation checks, separate from the actual Sit response replay above.
- The live HTTPS iOS development manifest and bundle both returned HTTP 200. The bundle includes the Solo version/score hero, Duel conversion, final Red/Green copy and existing global dog overlay. See [ios-dev-bundle.json](ios-dev-bundle.json).

The development preview route uses clearly labelled synthetic observations and real production result components. It cannot upload, save, or authorize a result. Browser layout checks and an iOS development bundle check do not substitute for a physical iPhone run.
