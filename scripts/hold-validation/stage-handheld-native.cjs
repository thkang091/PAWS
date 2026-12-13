#!/usr/bin/env node
"use strict";
// Private, minimal staging only. Never submits a cloud job or deploys an app.
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { CAPTURE_PROTOCOL, validateCaptureCase } = require("./capture-contract.cjs");
const root = path.resolve(__dirname, "../..");
const label = process.argv[2] ?? "handheld-front-v1";
const manifestRelative = process.argv[3] ?? "scripts/hold-validation/data-handheld-front-v1/manifest.json";
if (!/^[a-z0-9-]+$/.test(label)) throw new Error("Use a simple stage label.");
const inside = (base, candidate) => {
  const relative = path.relative(base, candidate);
  return relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
};
const manifestPath = path.resolve(root, manifestRelative);
if (!inside(root, manifestPath)) throw new Error("Manifest must be inside the workspace.");
const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
if (!Array.isArray(manifest.cases) || !manifest.cases.length) throw new Error("No admitted real videos. Nothing will be uploaded.");
const stage = path.join(root, ".expo", `hold-validation-${label}-cloud`);
const hash = bytes => crypto.createHash("sha256").update(bytes).digest("hex");
const mediaRoot = path.resolve(root, ".hold-validation-media/handheld-front-v1");
const pending = new Map();
const add = (relative, bytes) => {
  if (!inside(stage, path.resolve(stage, relative))) throw new Error("Staged path escapes project.");
  if (pending.has(relative)) throw new Error("Duplicate staged file.");
  pending.set(relative, bytes);
};
for (const entry of manifest.cases) {
  const capture = validateCaptureCase(entry, manifest);
  if (entry.dataKind !== "real-video" || !capture.ok) throw new Error(`Rejected capture ${entry.id}: ${capture.reason ?? "not_real_video"}`);
  const video = fs.realpathSync(path.resolve(path.dirname(manifestPath), entry.videoPath));
  if (!inside(mediaRoot, video)) throw new Error("Only the new handheld-front private media can be staged.");
  const bytes = fs.readFileSync(video);
  if (hash(bytes) !== entry.sha256) throw new Error(`Video hash mismatch: ${entry.id}`);
  const relative = path.relative(root, video).split(path.sep).join("/");
  if (!pending.has(relative)) add(relative, bytes);
}
const nativeManifest = "scripts/hold-validation/data-handheld-front-v1/manifest.json";
// Retain capture review and frozen annotations; hashes bind the exact selection.
add(nativeManifest, Buffer.from(JSON.stringify({ ...manifest, cases: manifest.cases.map(entry => ({ ...entry,
  videoPath: "../../../" + path.relative(root, path.resolve(path.dirname(manifestPath), entry.videoPath)).split(path.sep).join("/") })) }, null, 2)));
for (const file of ["scripts/hold-validation/capture-contract.cjs", "scripts/hold-validation/native/run.mjs",
  "scripts/hold-validation/native/main.swift", "modules/paws-pose/ios/HoldPoseExtractor.swift"]) {
  add(file, fs.readFileSync(path.join(root, file)));
}
const app = JSON.parse(fs.readFileSync(path.join(root, "app.json"), "utf8")).expo;
add("app.json", Buffer.from(JSON.stringify({ expo: { name: "PAWS Private Handheld Frontal Validation", slug: "paws", owner: app.owner,
  version: app.version, ios: { bundleIdentifier: app.ios.bundleIdentifier }, extra: { eas: { projectId: app.extra.eas.projectId } } } }, null, 2)));
add("package.json", Buffer.from(JSON.stringify({ name: "paws-private-handheld-validation", version: "1.0.0", private: true,
  dependencies: { expo: "~56.0.22" } }, null, 2)));
const profile = JSON.parse(fs.readFileSync(path.join(root, "eas.json"), "utf8")).build["hold-native-validation"];
add("eas.json", Buffer.from(JSON.stringify({ cli: { appVersionSource: "local" }, build: { "hold-native-validation": { ...profile, distribution: "internal" } } }, null, 2)));
add(".eas/build/hold-native-validation.yml", fs.readFileSync(path.join(root, ".eas/build/hold-native-validation.yml")));
add(".easignore", Buffer.from("node_modules/\n.env*\n.expo/\nartifacts/\n*.log\n*.pem\n*.key\n*.p12\n"));
// Complete all validation in memory before creating the new stage.
if (fs.existsSync(stage) && fs.readdirSync(stage).length) throw new Error("Use a fresh label; existing stage is immutable.");
for (const [relative, bytes] of pending) {
  const destination = path.join(stage, relative);
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  fs.writeFileSync(destination, bytes, { flag: "wx" });
}
const files = [...pending].map(([file, bytes]) => ({ path: file, bytes: bytes.length, sha256: hash(bytes) }));
const audit = { version: 1, createdAt: new Date().toISOString(), captureProtocol: CAPTURE_PROTOCOL, cloudSubmitted: false,
  noAppDeployment: true, stage: path.relative(root, stage).split(path.sep).join("/"), caseCount: manifest.cases.length,
  mediaBytes: files.filter(file => file.path.startsWith(".hold-validation-media/")).reduce((n, file) => n + file.bytes, 0),
  manifestSha256: hash(fs.readFileSync(manifestPath)), files };
const auditDir = path.join(root, "docs/qa/handheld-front-2026-11-12");
fs.mkdirSync(auditDir, { recursive: true });
const auditPath = path.join(auditDir, `${label}-stage-audit.json`);
fs.writeFileSync(auditPath, JSON.stringify(audit, null, 2) + "\n", { flag: "wx" });
console.log(JSON.stringify({ stage, caseCount: audit.caseCount, mediaBytes: audit.mediaBytes, auditPath }));
