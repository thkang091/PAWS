#!/usr/bin/env node
"use strict";
// Isolated Node filesystem adapter: not React Native AsyncStorage or an iPhone test.
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const crypto = require("node:crypto");
const { loadProduction } = require("./evaluate.cjs");

async function main() {
  const input = JSON.parse(fs.readFileSync(0, "utf8"));
  const directory = path.resolve(process.argv[3] ?? "");
  if (path.dirname(directory) !== path.resolve(os.tmpdir()) || !path.basename(directory).startsWith("paws-hold-file-audit-")) {
    throw new Error("File audit requires its own isolated temporary directory.");
  }
  const phase = process.argv[2];
  if (!["save", "reload", "failure", "final"].includes(phase)) throw new Error("Unknown storage audit phase.");
  const production = loadProduction(input.root, { extractorFile: input.extractorFile });
  if (JSON.stringify(production.files) !== JSON.stringify(input.productionFiles)) {
    throw new Error("Production source changed between evaluation and storage audit processes.");
  }
  let writes = 0, writeAttempts = 0;
  const filename = key => path.join(directory, `${crypto.createHash("sha256").update(key).digest("hex")}.json`);
  const adapter = {
    async getItem(key) {
      try { return await fs.promises.readFile(filename(key), "utf8"); }
      catch (error) { if (error.code === "ENOENT") return null; throw error; }
    },
    async setItem(key, value) {
      writeAttempts++;
      if (phase === "failure") throw new Error("Injected file adapter write failure.");
      const destination = filename(key), temporary = `${destination}.${process.pid}.tmp`;
      await fs.promises.writeFile(temporary, value, { flag: "wx" });
      try { await fs.promises.rename(temporary, destination); writes++; }
      finally { await fs.promises.unlink(temporary).catch(error => { if (error.code !== "ENOENT") throw error; }); }
    },
  };
  const store = production.createLongestHoldRecordsStore(adapter);
  const scope = { userId: "evaluation-user", dogId: "evaluation-dog" };
  const before = await store.load(scope);
  const output = { phase, pid: process.pid, before };
  if (phase !== "final") {
    // Re-run production verification in this process; serialized/cloned results
    // must never bypass the verifier's original-result provenance check.
    const result = production.verifyLongestHold(input.round);
    const saveInput = { recordingId: input.id, result, recordedAt: "2026-01-01T00:00:00.000Z" };
    output.verificationStatus = result.status;
    if (phase === "failure") {
      const failedId = input.id === "file-audit-failure" ? "file-audit-failure-other" : "file-audit-failure";
      try { await store.save(scope, { ...saveInput, recordingId: failedId }); output.writeFailureRejected = false; }
      catch { output.writeFailureRejected = true; }
    } else if (result.status !== "verified") {
      try { await store.save(scope, saveInput); output.nonVerifiedRejected = false; }
      catch { output.nonVerifiedRejected = true; }
    } else if (phase === "save") {
      try { await store.save(scope, { ...saveInput, result: JSON.parse(JSON.stringify(result)) }); output.clonedResultRejected = false; }
      catch { output.clonedResultRejected = true; }
      try { await store.save(scope, saveInput, { shouldSave: () => false }); output.cancelledSaveRejected = false; }
      catch { output.cancelledSaveRejected = true; }
      const saved = await Promise.all([store.save(scope, saveInput), store.save(scope, saveInput)]);
      output.idempotent = saved[0].alreadySaved === false && saved[1].alreadySaved === true;
    } else {
      const retried = await store.save(scope, saveInput);
      output.retryAlreadySaved = retried.alreadySaved === true;
    }
  }
  output.loaded = await store.load(scope);
  output.otherDog = await store.load({ ...scope, dogId: "another-dog" });
  output.otherUser = await store.load({ ...scope, userId: "another-user" });
  output.writes = writes;
  output.writeAttempts = writeAttempts;
  process.stdout.write(JSON.stringify(output));
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
