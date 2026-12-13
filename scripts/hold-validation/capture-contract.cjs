"use strict";

// Capture metadata must come from source-video review/measurement, never from
// the posture model or the 2D skeleton being evaluated.
const CAPTURE_PROTOCOL = "handheld-front-0-60-v1";
const object = value => value !== null && typeof value === "object" && !Array.isArray(value);
const finite = value => typeof value === "number" && Number.isFinite(value);
const nonempty = value => typeof value === "string" && value.trim().length > 0;
const angleRange = (range, low, high) => object(range) && finite(range.min) && finite(range.max) &&
  range.min <= range.max && range.min >= low && range.max <= high &&
  ["measured", "visual_estimate"].includes(range.method);

function validateCaptureCase(entry, manifest = {}) {
  const reject = reason => ({ ok: false, reason });
  if (manifest.retired === true || entry?.retired === true) return reject("retired_capture_corpus");
  if (manifest.captureProtocol !== CAPTURE_PROTOCOL) return reject("missing_or_unsupported_capture_protocol");
  const c = entry?.capture;
  if (!object(c) || c.protocol !== CAPTURE_PROTOCOL) return reject("missing_or_unsupported_capture_metadata");
  if (!["frontal", "front_oblique"].includes(c.view)) return reject("capture_not_frontal");
  if (!angleRange(c.pitchDegrees, 0, 60)) return reject("capture_pitch_outside_0_60_or_unreviewed");
  if (!angleRange(c.yawDegrees, -45, 45)) return reject("capture_yaw_outside_front_or_unreviewed");
  if (!["handheld_confirmed", "handheld_observed"].includes(c.cameraHandling)) return reject("capture_not_handheld");
  if (!["natural_handheld", "deliberate_camera_motion", "none_visible", "mixed"].includes(c.cameraMotion)) return reject("missing_camera_motion_annotation");
  if (!["stationary", "moving", "transitioning", "mixed"].includes(c.dogMotion)) return reject("missing_dog_motion_annotation");
  const r = c.review;
  if (!object(r) || !nonempty(r.reviewer) || !nonempty(r.reviewedAt) || !Number.isFinite(Date.parse(r.reviewedAt)) ||
      r.independentOfModel !== true || r.reviewedBeforeInference !== true ||
      !Array.isArray(r.evidence) || !r.evidence.length || !r.evidence.every(nonempty)) return reject("capture_review_missing_or_model_dependent");
  const span = c.reviewedRangeMs;
  if (!object(span) || !finite(span.start) || !finite(span.end) || span.start < 0 || span.end <= span.start ||
      !finite(entry.cueVideoMs) || !finite(entry.endVideoMs) || entry.endVideoMs <= entry.cueVideoMs ||
      span.start > entry.cueVideoMs || span.end < entry.endVideoMs) return reject("capture_review_does_not_cover_round");
  // Confirmed mounting and calibrated geometry are required for acceptance.
  // A plausible public-video estimate is useful exploratory evidence only.
  const tier = c.cameraHandling === "handheld_confirmed" && c.pitchDegrees.method === "measured" && c.yawDegrees.method === "measured"
    ? "acceptance" : "exploratory";
  const pitch = c.pitchDegrees;
  const pitchBand = pitch.max <= 20 && pitch.min < 20 ? "0-20"
    : pitch.min >= 20 && pitch.max <= 40 && pitch.min < 40 ? "20-40"
    : pitch.min >= 40 && pitch.max <= 60 ? "40-60" : "cross-band";
  return { ok: true, tier, pitchBand, cameraMotion: c.cameraMotion, dogMotion: c.dogMotion,
    angleEvidence: { pitch: c.pitchDegrees.method, yaw: c.yawDegrees.method } };
}

function summarizeCaptureCoverage(cases, manifest) {
  const accepted = [], excluded = [];
  for (const entry of cases) {
    const result = validateCaptureCase(entry, manifest);
    (result.ok ? accepted : excluded).push({ id: entry.id, ...result });
  }
  const tiers = Object.fromEntries(["acceptance", "exploratory"].map(tier => {
    const items = accepted.filter(item => item.tier === tier);
    const bands = Object.fromEntries(["0-20", "20-40", "40-60", "cross-band"].map(band =>
      [band, items.filter(item => item.pitchBand === band).length]));
    return [tier, { cases: items.length, pitchBands: bands,
      cameraOnlyMotionCases: items.filter(item => item.dogMotion === "stationary" && ["natural_handheld", "deliberate_camera_motion", "mixed"].includes(item.cameraMotion)).length,
      dogMotionCases: items.filter(item => ["moving", "transitioning", "mixed"].includes(item.dogMotion)).length }];
  }));
  return { protocol: CAPTURE_PROTOCOL, tiers, excluded,
    acceptanceEstablished: false,
    note: "Capture coverage is an inventory, never a passing accuracy or game acceptance result. Estimated angles/handling are exploratory only." };
}

module.exports = { CAPTURE_PROTOCOL, validateCaptureCase, summarizeCaptureCoverage };
