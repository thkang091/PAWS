# Duel flow screen review

These screenshots render the production `DuelLiveView` in the existing app's development-only review route. The game states come from `createDuelLiveState` and `reduceDuelLive`, with explicit local development observations. They are not a separate HTML mockup, a hosted match, a physical two-device test, or a real Gemini verdict.

The screen sequence for each game is preparation → first active turn → handoff as the first player sees it → the friend's active screen → next turn/round → final result. Just Right alternates the opening player each round, so its second round begins with the friend again. One More grows to three moves after the first two completed turns. Pawrange records two turns before the second-round view and finishes after three attempts per player.

For posture-game camera previews, the existing `golden-recording.png` sample is used. The Pawrange camera area is left empty instead of showing unrelated footage as verified evidence. Its object labels and size bands are simulated development inputs.

The contact sheets preserve the original app screenshot pixels. Korean sequence captions and the simulation notice sit outside the screenshots. Individual screenshots are also retained for full-size inspection.

The expanded scene fixtures passed three game-specific tests against the actual reducer's participant, record-count, round and sequence transitions. Expo development web export passed. `render-checks.json` records **24 passing actual screen captures**: 18 flow screens at 390×844, plus six preparation/result screens at 360×740. The Duel chrome used simulated top/bottom safe areas of 47/34 px. All controls remained within the viewport and there was no document overflow.

`picker-checks.json` records seven passing interaction/geometry groups: Solo's 1→2→3 choice and confirmation, draft cancellation, adjacent-duplicate rejection, One More's explicit Add + ready boundary, and previous-pose exclusion while preparing the next turn. The panel was checked at 390×844 and 360×640. The selected illustrations, primary action, and order stayed visible without document scrolling.

Final overview images: `pose-picker-flow.png`, `one-more-flow.png`, `just-right-flow.png`, and `pawrange-flow.png`. Individual screenshots retain the original viewport dimensions. A development-preview image sizing correction keeps the existing sample photo inside the camera viewport; production camera code was not changed. Picker interactions use direct taps on visible controls without programmatic scrolling.

After the final capture, the owned temporary localhost server and isolated headless Chrome trees were stopped. QA ports 18958/9347 were closed; the existing iPhone development servers on 18942 and 8081 remained running.
