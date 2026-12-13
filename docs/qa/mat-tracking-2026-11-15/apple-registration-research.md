# Apple registration research — 2026-11-15

Read-only research for the native manual-mat tracker. No UI, scoring, or implementation changes. Registration is a fallback candidate, not a validated replacement for the rectangle tracker.

## Verified API behavior

- **Direction and units:** Apple's downloadable `ImageRegistration/Shared/ImageRegistration.swift` creates the handler with the reference image and the targeted request with the floating image. Its geometry helper multiplies the returned matrix by floating-image pixel coordinates, divides by the homogeneous component, and uses the output corners to warp the floating image into the reference. It uses the image extent, with top corners at `maxY`. For previous-to-current tracking, therefore use **targeted = previous; handler = current**, and **bottom-left pixel coordinates**. [Apple sample description](https://developer.apple.com/documentation/vision/aligning-similar-images), [official sample ZIP](https://docs-assets.developer.apple.com/published/af283219b3d2/AligningSimilarImages.zip).
- **ROI:** `regionOfInterest` describes a rectangle in normalized coordinates of the processed image, starting at its lower-left. Out-of-range rectangles make the request fail. The general documentation does not specify a polygon mask or guarantee how a paired-image registration ROI changes returned matrix coordinates. [Apple ROI reference](https://developer.apple.com/documentation/vision/vnimagebasedrequest/regionofinterest).
- **Confidence:** Apple explicitly allows `confidence == 1` to mean that the observation has no meaningful confidence measure. A high value alone is insufficient evidence of correct mat alignment. No registration-specific confidence calibration was found in the inspected official documentation. [Apple confidence reference](https://developer.apple.com/documentation/vision/vnobservation/confidence).
- **Input similarity:** Apple recommends highly similar scene content with only a small perspective difference for best alignment. [Apple sample](https://developer.apple.com/documentation/vision/aligning-similar-images).
- **Temporal variant:** `VNTrackHomographicImageRegistrationRequest` registers against the previous frame; its output is not an accumulated transform back to the selected seed. [Apple stateful registration reference](https://developer.apple.com/documentation/vision/vntrackhomographicimageregistrationrequest).

## Application to PAWS — engineering recommendations

For a PAWS corner `(u,v)` normalized from the top-left, convert to `(u*Wprev, (1-v)*Hprev, 1)`, apply the previous-to-current matrix, divide x and y by z, then normalize with the current image dimensions and flip y back. Use the **actual downscaled tracking-buffer dimensions**, not original camera metadata. A matrix estimated on a 360×640 copy must not receive coordinates measured in 720×1280 pixels.

If explicit crops/resizing are introduced, preserve their coordinate transforms. With `Aprev` and `Acurr` mapping full-image pixels into the registration images, the full-image transform is `inverse(Acurr) * Hregistration * Aprev`. Do not assume a crop's origin is zero in the original image. An asymmetric known-translation/perspective calibration image should verify direction, y-axis and units before evaluating real clips; label that check synthetic.

The supplied videos have a stationary screen-space text caption. Exclude it from both registration inputs: otherwise it can favor an identity transform while the real scene moves. A mat bounding rectangle also contains the moving dog and sometimes a hand. A rectangular ROI does not exclude those interior regions. Candidate strategies include several visible static border patches or feature correspondences filtered outside moving regions; a full-frame matrix is not evidence that the selected mat was tracked.

The current probes contain **raised platforms**. Nearby floor features are not coplanar with the platform top, so floor registration can introduce parallax error during phone translation. A flat fabric mat lying on the floor is a different case. Do not silently treat these as equivalent validation data.

Retain geometric checks and add independent local alignment evidence. Reject nonfinite/singular transforms, unstable homogeneous denominators, implausible jumps, nonconvex results and out-of-frame corners. Forward/backward consistency and residuals on visible static target patches can help detect errors, but even mutually consistent transforms can follow the wrong moving surface. Compare periodically to trusted reference frames to detect accumulated drift. Do not lower guards merely to extend the reported tracking duration.

## Exact outdoor loss frame

Posthoc visual review of `manual-probe-v1/outdoor-loss-1.7.png` finds the front-left top-surface/frame vertex approximately at x=0–4px, y=334–340px in a 360×640 image. The exact vertex is ambiguous at the crop boundary. With the existing ±5px annotation uncertainty, its interval crosses the image edge. Classify this as **edge proximity / ambiguous corner visibility**, not a proven full target exit. Withhold precise four-corner accuracy scoring at this timestamp; keep the previously frozen evaluation labels unchanged.

This note does not establish successful tracking, real-device latency, or general accuracy. The native diagnostics and real-video replay remain decisive.
