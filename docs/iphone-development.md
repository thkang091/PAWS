# PAWS on a physical iPhone (Windows)

Expo project: https://expo.dev/accounts/tminjae1124/projects/paws

iOS bundle identifier: `com.tminjae1124.paws`.
The Android package identifier is unchanged.

## Register the iPhone

Open PowerShell in the PAWS directory:

```powershell
cd C:\Users\Minjae\Desktop\PAWS
$env:EXPO_NO_DOTENV = '1'
eas device:create
```

Use the linked Expo account, sign in with the Apple Developer account in the terminal,
and complete Apple's two-factor authentication. Choose the correct paid Apple team,
then **Website** registration. Open the generated link in Safari on the iPhone and
install the registration profile in Settings. Keep passwords and verification codes
out of chat and source files.

`EXPO_NO_DOTENV` prevents local runtime configuration from being resolved into cloud
project metadata. `.easignore` excludes environment files, backend source, local
build output, and logs. Shipped app assets and package patches remain included;
the private validation-video corpus and its harness are excluded.

## Build and install

The existing registered iPhone and ad hoc signing can be reused. After device
registration completes, in the same PowerShell window:

```powershell
eas build --platform ios --profile development --clear-cache
```

Allow EAS to create the required signing certificate and provisioning profile if
none are available. Select the registered iPhone. The build is for internal
distribution; it does not submit PAWS to the App Store.

When the build succeeds, open its Install link/QR on the iPhone. Enable Developer
Mode under Settings > Privacy & Security and restart when prompted.

The EAS `development` environment contains the intended client configuration:
`EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY`, and
`GOOGLE_MAPS_API_KEY`. These were configured with sensitive visibility after user
approval. The Maps key must be available during the native build as well as when
Metro resolves the runtime configuration. Backend and AI credentials are not
needed in the mobile build.

## Connect to this PC

Use the HTTPS tunnel for this iPhone. The previous HTTP connection was rejected
by iOS App Transport Security. Start Metro in a separate PowerShell window in the
project directory. This PC already has Expo's tunnel helper installed globally;
`NODE_PATH` lets Expo find it on this Windows setup:

```powershell
$env:NODE_PATH = (npm root -g).Trim()
npm run start:iphone -- --tunnel
```

After installing the build, scan the server's QR code with the iPhone camera and
open PAWS. The installation QR and Metro connection QR have different purposes.
The active HTTPS address for this session is
`https://v-muyxc-tminjae1124-18942.exp.direct`; use the address printed by Expo if a
later tunnel receives a different one. The iOS manifest and its bundle URL must
both use HTTPS. The PC and tunnel must remain running while testing.

Metro uses port 18942, separate from the Android development server on 18941.
For a compatible LAN setup, `npm run start:iphone` remains available; it requires
the same Wi-Fi and private-network firewall access.

JavaScript, caption, and screen changes reload from Metro. Native dependencies or
native app configuration changes require another iOS build. The cloud development
build excludes local `.env` files. The iPhone server loads only explicitly listed
public app settings from the local environment, excluding backend and AI secret keys.
It also deliberately restores only `GOOGLE_MAPS_API_KEY` for the Maps client:
`app.config.js` uses it in native configuration and runtime `extra`. The key is
client configuration, not a backend or AI credential. Restart Metro after changing
these settings.

Current Gemini consumers use the authenticated Supabase `gemini` Edge Function
through `src/services/geminiProxy.ts`; no Gemini key is bundled in the app. A new
native build does not configure or verify Edge Function deployment, provider
secrets, OAuth providers, or database migrations.

## Status

- Expo project linked and `expo-dev-client` installed.
- Development profile targets physical devices.
- Apple login, iPhone registration, and ad hoc signing are configured.
- First iOS build compiled on 2026-10-01 but crashes at launch; do not install it:
  https://expo.dev/accounts/tminjae1124/projects/paws/builds/dab1a0d9-974c-43be-bdd5-57874a8f8b00
- Metro's iOS manifest and JavaScript bundle return HTTP 200. Device installation
  and an actual iPhone run of each replacement build still require verification.
- Build 2 succeeded and passed IPA dependency verification (20 binaries, 76
  required `@rpath` references, including embedded ExpoModulesJSI):
  https://expo.dev/accounts/tminjae1124/projects/paws/builds/57213495-5dd2-48e8-9da7-39d1dd5d2a18
- Build 3 (2026-10-04) added native WebView for the 1-1 YouTube pilot;
  build 2 lacks `RNCWebViewModule`. The IPA passed the
  same 20-binary/76-reference check and contains native `RNCWebViewModule` and
  `RNCWebViewImpl` classes. It lacks the Print, Sharing, and WebBrowser native
  modules added by the newer main branch. Current compatibility guards allow
  routes to load on build 3, but those features require an updated binary:
  https://expo.dev/accounts/tminjae1124/projects/paws/builds/18920e7a-59e1-4f53-ad45-a884a7e37ba4
- **Build 4: FINISHED** at `2026-11-04T03:08:39Z`, submitted 2026-11-03 with
  the latest merged Train/Care/Profile/Shop and Game source:
  https://expo.dev/accounts/tminjae1124/projects/paws/builds/def112b2-dec6-468f-913b-62d0b0bb314c
  The downloaded IPA is 39,990,285 bytes, identifies as
  `com.tminjae1124.paws` version `1.0.0`, build `4`, and requires iOS 16.4 or
  later. Framework verification passed: 21 binaries, 82 required `@rpath`
  references, and embedded `ExpoModulesJSI`.
  Binary inspection confirmed `ExpoPrintModule`, `SharingModule`,
  `WebBrowserModule`, `RNCWebViewModule`, `RNCWebViewImpl`, `GMSMapView`, and
  `GMSServices`. The intended Maps client key is present in the native binary;
  its value is not recorded here. The signing profile includes the same one
  registered iPhone and signing certificate as build 3 and expires 2027-07-15.
  **Installation and runtime checks on the physical iPhone are still pending.**
- **Build 5: FINISHED** at `2026-11-04T18:50:44Z`, with Solo centered acquisition
  and on-device object tracking:
  https://expo.dev/accounts/tminjae1124/projects/paws/builds/7508d9fa-70d1-4830-8687-b3c2265eae6c
  The downloaded IPA is 39,742,363 bytes, version `1.0.0`, build `5`, with
  minimum iOS 16.4. Framework verification passed: 18 binaries and 67 required
  `@rpath` references, including embedded `ExpoModulesJSI`. Expo Camera is now
  compiled from source and linked into the app; binary inspection confirmed
  `PawsObjectTracker`, `pawsTrackingVersion`, and `onPawsTrackingUpdate` in PAWS.
  `UIViewControllerBasedStatusBarAppearance` remains `false`, matching the
  existing Expo status bar handling. **Physical-device tracking and recording
  transition checks remain pending.**

Build 6 finished on **2026-11-10 (America/Chicago)** with the latest Longest Sit / Down changes:
https://expo.dev/accounts/tminjae1124/projects/paws/builds/28b9b23b-130e-4ca8-b732-8a19d13ce703

The downloaded IPA is 39,826,611 bytes, version `1.0.0`, build `6`, and uses the
same app identifier and the same one registered iPhone as build 5. The signing
profile expires 2027-07-15 UTC. Framework verification passed: 18 binaries and
67 required `@rpath` references, including embedded `ExpoModulesJSI`. Native
posture-extraction and camera timing/event markers were confirmed in the actual
PAWS executable. The app minimum remains iOS 16.4; **posture checks require iOS 17+**.

Install this build over the existing PAWS development app, then reconnect to the
HTTPS development server. The installation QR and server-connection QR are different.
Choose Longest Sit / Down → Set up camera → Sit or Down → Start round. After the
Ready and posture cue, complete the 20-second countdown and submit the video for
its on-device check. The X cancels an unfinished round and returns to
the ready screen. A signed-in account with a selected dog is required to save the result.
Personal-best cards are currently hidden. Physical-device recording, inference
accuracy, permissions, interruption recovery and save/reopen behavior still need
the user's device test; successful compilation and IPA checks do not prove those.

At the build 6 milestone, other Solo games recorded a real video and played the local
clip on review, while judging and result persistence were still a demo. Build 7 replaces
that path with the implementation described below.
The framing guide's automatic object tracking requires build 5 or later; older
binaries retain a manual center guide and can still record normally.

Official guide: https://docs.expo.dev/tutorial/eas/ios-development-build-for-devices/

## Build 14 — current development build

Build 14 finished on 2026-12-22 from `final_polish` (24bb2d8):
https://expo.dev/accounts/tminjae1124/projects/paws/builds/08abffdc-a701-49ed-a1b7-54520a2e007e

iOS mutes haptics while the microphone records. This build allows them as each Solo recording starts (in the expo-camera
patch), so the short buzz at the start of a round and on each cue change can be felt. Duel takes silent photos and does
not need it. **The buzz still needs a check on the physical iPhone.** [Build evidence and QR codes](qa/ios-build14-2026-12-22/).

## Build 13 — previous development build

Build 13 finished on 2026-12-22 from `final_polish` (7519e01):
https://expo.dev/accounts/tminjae1124/projects/paws/builds/a0a726c2-5ef5-45d4-9db0-575ee6f64402

Every game camera opens at 0.7x, with a switch to 1x: all Solo games, Duel, and Tournament filming. 0.7x is a crop of
the ultra-wide back camera (`pawsWideZoom` in the expo-camera patch), so preview, recording, photos and tracking share
one view. The front camera, phones without that lens and older builds stay at 1x with no switch. QR scanning and the
system camera used for Tournament photos are unchanged. **The view, focus and low-light quality still need a check on
the physical iPhone.** [Build evidence and QR codes](qa/ios-build13-2026-12-22/).

## Build 12 — previous development build

Build 12 finished on 2026-12-22 from `final_polish` (cb785a0):
https://expo.dev/accounts/tminjae1124/projects/paws/builds/ab06f2ad-c6cd-4589-8edb-99f2c05944f6

It adds the live mat outline for Spot Sprint and Red Light, Green Light ([how it works](solo-mat-outline.md)).
The Swift code compiled and the outline model is inside the app unchanged. **Whether the model runs, how fast, and
how well it finds a real mat still need a check on the physical iPhone.** Older builds keep the previous selector.
[Build evidence and QR codes](qa/ios-build12-2026-12-22/).

## Build 11 — previous development build

Build 11 finished on 2026-12-22 from `final_polish` (5d432bb):
https://expo.dev/accounts/tminjae1124/projects/paws/builds/3f1a2bb1-01b4-4f5c-b9f0-ef5c6f65b657

It adds the PAWS app icon and a matching yellow splash, so the icon, the splash and the launch motion share one
picture. A development build shows its own connection screen between the splash and the app; judge the whole
launch in a non-development build. **Checks on the physical iPhone are still pending.**
[Build evidence and QR codes](qa/ios-build11-2026-12-22/).

## Build 10 — previous development build

Build 10 finished on 2026-12-22 from `final_polish` (91bfed6):
https://expo.dev/accounts/tminjae1124/projects/paws/builds/fc46e371-1a06-4a76-8fcf-7c4dc567cc8e

It adds native Solo target scanning and target tracking, the PAWS logo splash on white, and the wider location
permission text. The IPA passed the framework, native-marker, signing and registered-device checks.
**Installation and camera behavior on the physical iPhone are still pending.**
[Build evidence and QR codes](qa/ios-build10-2026-12-22/).

## Build 9 — previous Solo play flow

Build 9 finished on 2026-11-13 at 10:05 UTC and was the internal development build for the AI-independent Solo flow.
[Build page](https://expo.dev/accounts/tminjae1124/projects/paws/builds/d6f15c3d-a65c-4692-8045-000ed945a082).
Install it over the existing app, then reconnect to the HTTPS development server.

Rules → camera and game settings → Ready → a complete 20-second round → video review → Save play record.
Sit/Down is chosen in the camera. Combo keeps the selected three-trick order visible without marking tricks successful.
Spot and Red/Green use a confirmed target boundary. The dog box remains a framing aid, including during recording.

No posture verification runs in this play flow. A saved play has `verificationStatus: unverified` and `scoreMs: null`;
20 seconds means the round window, never a claimed hold time. The full movie also includes the Ready pre-roll.
Video copies and settings stay in app document storage on this device, scoped to the current user and dog.
Open **Solo → Play records** to watch them again. Closing with the X discards an incomplete round and returns to its rules screen.

Build 9 decouples fixed recording orientation and recording clock events from posture analysis, and keeps the dog tracker
attached while recording. Older build 8 supports the AI-free Hold/Combo recording clock, but target recordings and continued
tracking require build 9. The build 8 native focus fix is retained.

Compilation, automated state/storage checks, and browser render checks are separate from physical-device tests.
Camera permission, optical focus, continuous tracking during filming, actual file playback and persistence after relaunch
still need an iPhone test. No dog is required to test this unscored capture/save flow.

See [implementation and QA](qa/solo-play-flow-2026-11-13/README.md) and [build evidence](qa/ios-build9-2026-11-13/README.md).

## Build 8 — previous camera focus development build

**Build 8 finished on 2026-11-12 at 00:03 America/Chicago.**
[Install build 8](https://expo.dev/accounts/tminjae1124/projects/paws/builds/9b3adf05-2fb2-4fd5-9f2f-b95b894a9ea1)
over the existing PAWS app; uninstalling is unnecessary.
Use the [installation QR](qa/ios-build8-2026-11-11/install-qr.png), then the
[development-server QR](qa/ios-build8-2026-11-11/server-qr.png).

This build applies the requested focus mode to the actual camera device after
input installation and session restart/foreground recovery. Build 7 could skip
this when the requested React prop matched the native view's cached default.
The actual device focus mode and adjustment state can now be inspected through
read-only `getPawsFocusStatus`; development-only logs contain no images or unique
device identifiers. Native changes require installing build 8, then reconnecting
to the server. Reloading JavaScript alone cannot install this native fix.

The 39,850,239-byte IPA passed the 18-binary/67-framework-reference check and all
12 required PAWS native markers, including both new focus markers. It retains
the same registered iPhone, app identifier and signing identity as build 7.
Near/far optical focus on the actual iPhone is still pending verification.
See the [focus fix and verification report](qa/ios-build8-2026-11-11/README.md).

## Build 7 — previous Solo development build

**Build 7 finished on 2026-11-11 at 21:19 America/Chicago.**
[Install the internal development build](https://expo.dev/accounts/tminjae1124/projects/paws/builds/a888f09f-7564-4ef2-b7f5-dbdc685c8984).
The [installation QR](qa/ios-build7-2026-11-11/install-qr.png) opens that build page.
After installation, scan the separate [development-server QR](qa/ios-build7-2026-11-11/server-qr.png)
to load the current app from the running HTTPS tunnel. Keep this PC and Metro running.
The server manifest and actual iOS JavaScript bundle both returned HTTP 200 over HTTPS.
This session disables file watching to avoid the Windows watcher startup failure;
restart Metro after further source edits. It does not change the installed native app.

The actual IPA passed ZIP/SHA256 checks, arm64/development-client inspection,
all 18 binary/67 required framework-reference checks, and all ten required PAWS
native markers. It includes the same one registered iPhone as build 6. The app
minimum is still iOS 16.4; automatic pose/target checks require iOS 17 or later.
The new target scanner and fixed preview/movie orientation capability are included.
Spot Sprint and Red Light, Green Light require this capability; build 6 cannot
start those target games with the current JavaScript.

All four Solo games now connect native recording, review, local verification and
per-account/per-dog records. Random Trick Combo uses three selected ordered poses;
Spot measures continuous four-paw occupancy of the locked target; Red/Green verifies
a complete red stop before a green finish. Longest Sit/Down keeps verified hold time.
The new live-guide recovery fix lets an unconfirmed moving dog settle at a new position.

**Recognition is not validated for reliable real-dog scoring.** The independent
three-video posture run missed both normal holds; the three new games have no
complete real-dog positive gameplay evaluation. The 333 passing tests cover rules,
synthetic functional integration, compatibility and limited real-input regression.
No physical iPhone is connected to this Windows host, so installation, camera
alignment, live performance and on-device AsyncStorage are still untested.
See [game-by-game methods and results](qa/ios-build7-2026-11-11/game-test-comparison.md),
[IPA inspection](qa/ios-build7-2026-11-11/ipa-audit.json), and the
[iPhone test plan](qa/ios-build7-2026-11-11/iphone-test-plan.md).

No commit, push, merge, App Store submission, production deployment or OTA update
was performed. This is only the user-authorized internal development build.

## Build 1 launch crash

The physical iPhone crash report identified `DYLD / Library missing` for
`@rpath/ExpoModulesJSI.framework/ExpoModulesJSI`. The IPA independently confirms
this missing dependency in PAWS and nine embedded frameworks.

The existing `expo-modules-jsi` patch included 461 generated-artifact diff blocks
from a local Mac build, including binary-file placeholders. `patch-package`
materialized zero-byte framework binaries. Expo's stub-generation script checks
for file existence (`-f`), so these prevented creation of valid dynamic stubs
before CocoaPods decided which frameworks to embed. Later compilation produced
the real JSI framework, but it was absent from the final app bundle.

The patch now preserves only its 14 original Swift source changes. Generated
`Products`, `.DerivedData`, and `.generated` entries are removed. Rebuild with a
clean EAS cache and verify the actual IPA, not just the compilation result:

```powershell
python scripts/verify-ios-frameworks.py path/to/PAWS.ipa
```

The verifier follows required Mach-O `@rpath` dependencies from the app and its
embedded frameworks. Build 1 fails this check, matching the device report.
Build 2 passes the same check. Physical-device launch remains to be confirmed
after installing the replacement build.
