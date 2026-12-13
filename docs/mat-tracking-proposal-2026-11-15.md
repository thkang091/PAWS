# Handheld mat selection and tracking — proposal

Status: historical design proposal. The recognition-only implementation and its measured limits are recorded in [the implementation notes](mat-tracking-implementation-2026-11-15.md) and [validation report](qa/mat-tracking-2026-11-15/REPORT.md). The subsequent user instruction preserves the existing game flow and screen; proposed frozen-frame interactions, state text and other UI changes below are not part of this implementation.

## Observed implementation

- `SoloVerifiedCameraScreen.scanTarget` records a one-second setup clip. `TargetRectangleDetector` decodes one frame near 0.1s and runs `VNDetectRectanglesRequest`.
- This detects rectangular edges, not mat identity. Selection prefers the smallest detected rectangle containing the original preview tap. The tap and decoded frame are not synchronized.
- `SoloTargetSelector` stores four normalized image corners and projects the same corners through aspect-fill/mirror transforms. Automatic and manual selections have no temporal tracking or world anchor.
- The earlier target design explicitly assumed a stationary camera. That assumption conflicts with ordinary handheld filming.
- Review separately confirms the mat on an actual recorded frame. The existing video-verification prompt asks the model to follow that physical mat as the phone moves. Live overlay drift therefore does not itself prove that final verification treats the mat as screen-fixed.

## Recommended first implementation

Prioritize reliable tracking after manual selection, then improve automatic initialization. Both initialization paths must feed the same target tracker.

1. **Bind selection to one frame.** Use the existing native camera stream and its timestamp rather than capturing a separate one-second clip after the tap. Associate the tap and suggested polygon with that exact upright frame. For manual edits, show a frozen frame; before returning to live view, align that reference to the current camera frame. Do not apply old coordinates directly to a later frame.
2. **Follow four corners.** Prototype Apple Vision rectangle tracking from confirmed corners. Its quadrilateral output is more suitable than the current axis-aligned dog box. Keep dog and target identities independent. Reuse the same camera capture stream, with bounded background processing and latest-frame scheduling; do not create competing camera sessions.
3. **Correct perspective and drift.** Where rectangle tracking loses reliable edges, evaluate planar feature tracking and homography with outlier rejection. Use the mat and nearby coplanar floor; exclude moving dog/person regions and noncoplanar furniture. Refresh against trusted reference frames rather than indefinitely chaining uncertain updates. Feature-poor floors, blur, occlusion and flexible/folded mats remain failure cases.
4. **Handle loss explicitly.** Separate confirmed tracking, brief uncertainty, lost target and reacquisition. Never keep a bright fixed polygon that falsely implies a confirmed physical target. Do not silently switch to a nearby tile or rug. Reacquisition must match the selected target and plausible geometry; otherwise request another tap.
5. **Improve Auto using a short live-frame window.** Compare candidate consistency over several sharp frames, tap proximity and appearance/edge evidence. Account for camera motion before comparing candidates. Replace smallest-rectangle-only selection with identity-aware candidate scoring. An optional segmentation model/server request can help initialize difficult boundaries, but must be evaluated for pixel accuracy and latency. A successful initial mask does not replace temporal tracking.

Proposed user flow: **Tap mat → adjust only if needed → Start round**. Automatic detection is the default; manual adjustment is a fallback within the same flow. Suggested short state text: `Mat found`, `Finding mat…`, `Tap the mat again`. A tracked polygon follows the mat through setup, countdown and recording.

## Alternatives and escalation

| Option | Role | Main limitation |
| --- | --- | --- |
| Vision rectangle tracking | First iPhone prototype, reuse current native camera | Must measure drift and occlusion on real mats |
| Feature tracking + planar homography | Perspective correction/relocalization | Needs sufficient reliable coplanar image features |
| ARKit floor anchoring | Candidate for larger camera movement and partial target occlusion | Requires camera/recording integration work; anchors the floor, does not semantically identify a mat or follow a mat that slides |
| Prompted segmentation, such as SAM 2 | Initial region suggestion or offline comparison | Official implementation is GPU/PyTorch-oriented; iPhone deployment/performance is a separate project |
| External vision API | Initial suggestion or recorded-video check | Network-dependent; do not assume precise, low-latency continuous polygon tracking |

ARKit is worth a parallel technical spike if 2D tracking fails the handheld corpus. With floor detection and raycasting, confirmed corners can be attached to a real-world plane and reprojected for each camera pose. It still needs confidence handling under low texture, poor light and fast movement. A sliding mat must trigger visual correction or re-selection; a static world anchor alone would stay behind. The current Expo/AVCapture recording pipeline cannot simply be assumed to share camera ownership with a new ARSession; preview, capture clock, recording, orientation and existing dog analysis require explicit integration validation.

## Scoring contract

- Live outlines remain guidance, not authority for paw contact or game score.
- Record timestamped target identity/quality/polygon observations if later needed, aligned with the actual recording clock and image coordinate space.
- Preserve the confirmed recorded-frame reference and current authenticated video verification until the replacement is validated.
- Do not count unverifiable paw/target relations as inside. A brief live tracker loss should not automatically fail the game or alter the 20-second clock; the recorded-video check evaluates available evidence under existing rules.
- Red/Green needs special care: losing target identity during a required stop or finish must not manufacture a valid completion.

## Validation before rollout

Use newly recorded frontal handheld footage with a downward view in the requested 0–60° range. Do not reuse the retired side-view corpus as acceptance evidence.

Include: small hand shake, sideways translation, approach/retreat, tilt changes, dog covering corners, target leaving/reentering view, similar floor tiles, plain and patterned mats, weak contrast, low light and a mat sliding under the dog. Annotate visible corners and ambiguous intervals independently.

Measure initialization success and user corrections; corner error relative to mat size; confirmed coverage over a 20-second round; wrong-target switches; time to declare loss and reacquire; preview latency, dropped frames and device temperature. Test the whole path from setup through recording and review on an actual supported iPhone. These are planned measurements, not demonstrated accuracy.

## Primary references

- [Apple: rectangle detection](https://developer.apple.com/documentation/vision/vndetectrectanglesrequest)
- [Apple: tracking objects and rectangles through video](https://developer.apple.com/documentation/vision/tracking-multiple-objects-or-rectangles-in-video)
- [Apple: homographic image registration](https://developer.apple.com/documentation/vision/vnhomographicimageregistrationrequest)
- [OpenCV: feature matching and homography](https://docs.opencv.org/4.x/d1/de0/tutorial_py_feature_homography.html)
- [Apple: world tracking, plane detection and limitations](https://developer.apple.com/documentation/arkit/understanding-world-tracking)
- [Meta: SAM 2 reference implementation](https://github.com/facebookresearch/sam2)
