# Game flow polish

## Changes

- Removed the preplay "Score out of 100" section and duplicate equipment card. Solo games now have 3–4 short steps plus the full-20-second recording reminder. Target marking and review confirmation remain. Duel setup copy is shorter too.
- Result cards retain `/100` and the original time. Formula and timing-boundary explanation paragraphs were removed.
- The global Care dog now sits at the right edge below the header (`safeArea.top + 64px`). Existing cross-page display, ready-result action, retry, keyboard bounds and touch passthrough remain.
- Review returns to Game as uploading starts, with no completed-upload delay. Preparation failures remain in Review. The app-level job keeps the file alive through upload, analysis and local save.
- A sticky `uploadStarted` marker preserves the handoff even when a rapid upload error skips the intermediate UI render. It remains separate from `sent`; starting an upload does not claim delivery. Cached receipts also hand off correctly.
- Restored neutral corner framing before detection and after losing the dog. Actual detected boxes remain during countdown and recording. Distance, Visibility and Position use the existing detection snapshots; unknown values stay unconfirmed.
- Compact scanner bounds avoid overlapping the feedback row. No native detection, video rules, scoring formulas, backend or data schema changed.

## Validation

- Submission manager, recording lease, video client and play integration: **59 tests passed**. Coverage includes leaving before upload completion, immediate upload errors, preparation errors, retry, cached receipts, owner changes and safe file release.
- Existing framing, geometry and camera preparation: **73 tests passed**.
- TypeScript: passed.
- Copy/result layout: **12 checks passed** at 320px and 390px; see [copy-checks.json](copy-checks.json).
- Upload handoff and upper-right global notice: **10 checks plus retry passed** at 320px and 390px; see [handoff-floater-checks.json](handoff-floater-checks.json).
- iOS HTTPS development manifest/bundle: see [ios-dev-bundle.json](ios-dev-bundle.json).
- Framing layout: **24 checks passed** at 320px and 390px, including scanner/feedback separation on the compact Combo setup screen, detected box persistence through countdown/recording, loss, adjustment, reacquisition and unavailable tracking. See [framing-checks.json](framing-checks.json).

Browser tests use explicitly labelled development previews. The handoff preview invokes the production navigation hook with a synthetic sending event; it does not upload or save a result. Camera previews exercise production overlay components with controlled detection snapshots. No paid API request or database write was made. Physical iPhone detection and background-to-foreground timing still need a device check.

The initial preview-only handoff button was obscured by its own opt-in preview bubble; QA closes that bubble before pressing Preview sending. The real Review Submit button is in the bottom footer. QA also waits for the entry animation before measuring right-edge coordinates. Neither harness adjustment changes production navigation.
