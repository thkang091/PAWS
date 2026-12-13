#!/usr/bin/env node
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { loadProduction } = require("./evaluate.cjs");
const { CAPTURE_PROTOCOL } = require("./capture-contract.cjs");
const root = path.resolve(__dirname, "../..");
const filename = path.resolve(root, process.argv[2] ?? "docs/qa/handheld-front-2026-11-12/frozen-production.json");
const relative = path.relative(root, filename);
if (relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) throw new Error("Snapshot must stay in workspace.");
const loaded = loadProduction();
const names = [...new Set([...loaded.files.map(file => file.file), "scripts/hold-validation/capture-contract.cjs",
  "scripts/hold-validation/evaluate.cjs", "scripts/hold-validation/native/run.mjs", "scripts/hold-validation/native/main.swift"])];
const snapshot = { version: 1, captureProtocol: CAPTURE_PROTOCOL, createdAt: new Date().toISOString(),
  purpose: "Freeze existing production and revised evaluation before new handheld native outputs are inspected. No posture tuning on the new set.",
  rulesVersion: loaded.LONGEST_HOLD_RULES_VERSION, files: names.map(file => {
    const source = fs.readFileSync(path.join(root, file), "utf8");
    return { file, sha256: crypto.createHash("sha256").update(source).digest("hex"), source };
  }) };
fs.mkdirSync(path.dirname(filename), { recursive: true });
fs.writeFileSync(filename, JSON.stringify(snapshot, null, 2) + "\n", { flag: "wx" });
console.log(JSON.stringify({ filename, files: names.length, posturePolicy: loaded.diagnosticPolicy?.version }));
