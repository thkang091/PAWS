# Longest Sit / Down — local rendering QA

Date: 2026-11-10

## Confirmed actual app behavior

- Opened the running Expo app at `/game/play/longest-sit` using Cua Driver, in an isolated browser. No standalone HTML mock was used.
- Default Sit is selected. Selecting Down changes the checked radio and the personal-best label.
- `Set up camera` navigates with `stance=down`; the camera screen title reads `Longest Down` and Down remains checked.
- Web honestly displays `Record on your phone` and `Posture checks need the updated PAWS iPhone app (iOS 17+).` Start round is disabled. It does not fabricate a recording or a verified score.
- `Close camera` returns to the settings route with `stance=down`, and Down remains selected. This flow was independently observed through fresh Cua snapshots and repeated in the precise-size capture browser.
- At 390×844 and 360×800, document scroll width equals the viewport width. No horizontal overflow was observed. The 56px camera CTA stays fully visible at x=24 and bottom=16. Instructions and Bring along remain reachable by normal scrolling.
- Ready, Sit cue, Down cue, holding, unclear and interrupted states render without visible overlap at 390px. Holding also fits at 360px.

## Evidence boundaries

`dev-*.png` are explicitly labelled **Development fixture · no camera or record**. These screenshots render the real camera component with development presentation inputs. They demonstrate layout only: they are not evidence of recording, countdown/cue timing, Apple Vision inference, successful posture verification, saving, or personal-best calculation. No successful result or stored record was manufactured.

This Windows host has no connected ADB device or iOS runtime. Native camera recording, permissions, sound/haptics, background interruption, real video verification, review-player playback, and persistence against a real signed-in dog require an iOS 17+ development-build device pass. Web unsupported behavior was verified, not native capture success.

## Tooling and pre-existing bootstrap limitation

Cua Driver was the default browser-control path. Its exact-window background input and browser snapshots verified the actual setup/unsupported/back flow. On this host Chrome's minimum native window width stopped at ~501 CSS px. Cua's background DevTools shortcut was refused (`background_unavailable`), the background More tools menu action did not open the submenu, and native menu invocation was refused because the window could not be activated. Cua has no advertised viewport-emulation action. Therefore 390/360 screenshots were supplemented by a separate hidden headless Chrome profile and the existing local CDP QA helper. This browser only navigated/clicked the real running app and set viewport dimensions; it did not inject app state.

The first actual app load failed at the pre-existing `src/features/care/walk/PlannerMap.tsx:3` eager `react-native-maps` web import (`codegenNativeComponent is not a function`). A temporary Metro resolver mapped only that web import to a throw-on-render shim, allowing Game routes to boot. It did not replace game/camera/posture behavior or render a substitute Care screen. The temporary root Metro config and shim were removed after QA, and only the QA-owned Expo server was stopped.

## Game main preservation

All six checked files match the hashes captured before implementation: `app/(tabs)/game.tsx`, `app/(tabs)/_layout.tsx`, `ModeIllustration.tsx`, `modePaths.ts`, `PawsTabBar.tsx`, and `src/constants/design.ts`. Exact before/after SHA256 values are in `game-main-sha256.json`. `game-main-current-390.png` shows the current real route. This is source-integrity evidence, not a claim that an old reference image was pixel-compared.

## Screenshots

| File | Meaning |
| --- | --- |
| `setup-sit-390.png` | Actual setup; default Sit |
| `setup-down-390.png`, `setup-down-360.png` | Actual setup; selected Down |
| `setup-instructions-390.png` | Actual setup after scrolling; all rules and Bring along accessible |
| `camera-unsupported-390.png` | Actual web unsupported state; Start disabled |
| `setup-down-cua-desktop.png`, `camera-unsupported-cua-desktop.png` | Cua exact-tab captures, ~913×770 CSS px at Windows 175% scale |
| `dev-ready-390.png`, `dev-sit-390.png`, `dev-down-390.png` | Explicit development layout fixtures |
| `dev-holding-390.png`, `dev-holding-360.png`, `dev-unclear-390.png`, `dev-interrupted-390.png` | Explicit development layout fixtures |
| `game-main-current-390.png` | Actual existing Game main |

No install, commit, push, merge, deployment, remote data write, or production source edit was performed by this QA pass.
