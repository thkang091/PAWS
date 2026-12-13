# Duel Live gateway

Deployed on 2026-11-17 to the existing PAWS project `ytitmpodghiehzlmrhte` as
`duel-live` version 1, with migration `20261117182917_duel_live_games.sql`.
It uses the existing PAWS Auth/database, the private `duel-live-evidence` bucket, and a
server-side `GEMINI_API_KEY` with access to `gemini-3.8-live`.
`DUEL_LIVE_ALLOW_DEV` defaults to disabled. Deployment and device-test evidence is in
`docs/qa/duel-live-deploy-2026-11-17/`; see `docs/duel-iphone-testing.md` for key setup
and iPhone instructions. A successful provider handshake does not verify dog recognition.

The endpoint performs manual authentication. Deployment must disable the platform JWT
precheck (`--no-verify-jwt`, after checking the installed CLI help), because browser
WebSockets send their token in the first message. HTTP always requires a bearer token.
Never add either user JWTs or Gemini keys to application/client URLs or logs.

HTTP POST `{roomId, mode?, turnId?, command}` returns `{snapshot}`. Commands are defined in
`_shared/duel-live-contract.ts`. Every non-get command includes the current turn ID.
`{roomId, mediaRecordId, mode?}` returns `{url, expiresAt}` for a member-authorized private
representative image. Signed URLs expire after 60 seconds. Errors return `{error: code}`.

WebSocket first message: `{type:'auth', accessToken, roomId, turnId}`.
Server ready: `{type:'ready', epoch, serverNowMs, snapshot}`.
Frame: `{type:'frame', epoch, verificationId?, frame:{seq,capturedAtMs,uncertaintyMs,
jpegBase64,width,height}}`. Times are mapped to server milliseconds and include capture
and clock uncertainty. The camera timestamp is not treated as proof of real-world timing.
The gateway independently validates age, dimensions, byte bounds, order, room/actor,
epoch, phase and verification request. It never accepts a client-produced AI verdict.

Only the active player streams. Pawrange rejects frames before an explicit Verify command
and requires its current verification ID. Posture games stream during countdown/playing.
AI countdowns wait for the active player's Gemini setup to finish. The gateway then
rechecks membership and turn scope and claims its epoch atomically; provider warmup
does not consume the countdown or the next player's observation window.
Server events are `frame_ack` (accepted/busy/dropped), `snapshot`, and sanitized `error`.
There is one outstanding Gemini observation and no stale image backlog. Frames are limited
to one per second. A session lasts at most 100 seconds and ends when its turn changes.

Gemini uses ordered text/image parts in one request, strict function argument validation,
immediate function ACK and final turn completion before consuming the candidate. It is
not assumed to emit unsolicited reliable frame events. Provider speech is never played.
Binary JSON provider messages are decoded in arrival order so turn completion cannot
overtake a tool call or cancellation. Model windows are serialized: the actual cadence
is the slower of one image per second and the completed model response time.
Real model accuracy, device latency and native camera timing remain to be measured.

Pawrange's size bands are explicitly coarse, uncalibrated absolute-size estimates. The
model must return unknown when physical scale evidence is insufficient. An estimate is
not a calibrated centimeter measurement, and dog-head ratios are not scores.

Private images are uploaded only for a plausible Pawrange observation. A failed CAS with
an ambiguous transport outcome deliberately retains its image to avoid deleting evidence
that may already be committed. Before production, configure a retention job that checks
record references before deleting orphan objects, and a user-facing retention policy.
No full videos or microphone audio are uploaded by this path.
Observation-backed records retain their representative frame ID/hash, capture time and
uncertainty, server-selected model/prompt version, and reported limitations. Dev records
are labeled dev and never acquire Gemini provenance.
