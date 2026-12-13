# Product

<!-- impeccable:product-schema 1 -->

<!-- Drafted 2026-12-13 from the repository (README, docs/, app routes) without an interview round.
     Lines marked (inferred) still need MJ's confirmation. -->

## Platform

ios

## Users

- Dog owners who train and care for their own dog at home, phone in hand, dog in front of them. (inferred from README and Train/Care flows)
- In the Game tab: an owner playing a short challenge alone with their dog (Solo), with a friend whose dog is in the same room (Duel, same place), or against other players over a week (Tournament). (inferred from game routes)

## Product Purpose

PAWS is an iOS-first app for gamified dog training, daily care, private DogMoment memories, challenge games, and a restricted two-currency reward economy. Four bottom tabs: Train, Care, Game, Profile.

The Game tab turns trained behaviours (sit, down, stay, tricks, holding an object) into short, camera-verified challenges, so practice becomes play and a dog's progress becomes a score worth sharing.

## Positioning

Games are verified from real video of the owner's own dog: on-device pose tracking and Gemini review judge the round, and the server, not the client, decides scores and turns. (from docs/duel-gemini-live-design-2026-11-17.md and solo verification docs)

## Operating Context

- One hand holds the phone as a camera; the other hand and the owner's voice cue the dog. Rounds are 20 seconds; attention is on the dog, not the screen.
- Duel same-place: two phones, two dogs, one room; join by 6-character code or QR, both tap Ready, host picks a game, players take turns.
- Tournament, nearby rooms, Number Trail and online games are built by a teammate (Taehoon) and are out of scope for MJ's Game work unless asked.

## Capabilities and Constraints

- Solo games: Longest Sit / Down, Random Trick Combo, Spot Sprint, Red Light Green Light. 3-second countdown, 20-second capture, video review, AI check, 0–100 score; play records stay on the device.
- Duel games: One More! (하나 더!), Just Right! (딱 맞춰!), Pawrange (포오렌지). Rock, Paper, Woof (가위바위멍) is paused. Remote matchmaking is not connected yet.
- Game tab main: featured weekly games deck, mode deck (Solo, Duel, Tournament), Pet Shop, play menu for nearby rooms. (teammate-owned code on main)
- Stack: Expo 56, React Native 0.85, expo-router, Supabase, TanStack Query. Web export exists only for previews.
- Existing functionality must be preserved in any redesign; only the presentation layer changes.

## Brand Commitments

- Name: PAWS. Hand-drawn dog illustrations (assets/images/game/, ModeIllustration paths, ProfileDog) are existing brand assets. (inferred; confirm whether they are binding)
- Duel game names are Korean with English subtitles.

## Evidence on Hand

- Illustrations: `assets/images/game/*.png` (Higgsfield, provenance.json), mode art in `src/features/game/components/modePaths`.
- QA renders and verification records under `docs/qa/`.
- No real user testimonials, scores, or leaderboards for marketing; do not invent them.

## Product Principles

- The dog is the subject; the screen gets out of the way while a round is live.
- Verified, not claimed: scores come from the server's judgment of real video.
- Short and repeatable: a round should be startable within a few taps from the tab.
- Play together: Duel and Tournament exist to make training social. (inferred)

## Accessibility & Inclusion

- Honour Reduce Motion (existing code uses useReducedMotion) and VoiceOver labels on every control.
