import { createSoloSubmissionJobs } from "../features/game/flow/soloSubmissionJobs";
import type { SoloPlayOwner, SoloPlayRecord } from "../features/game/flow/soloPlayRecords";
import type { SoloVideoVerification } from "../features/game/flow/soloVideoVerification";
import { videoOwner, videoRecording } from "./fixtures/soloVideo";

function deferred<T>() {
  let resolve!: (value: T) => void, reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
const flush = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };
// Manager tests use controlled transport/storage doubles, not model accuracy evidence.
const receipt = { requestId: "controlled-test" } as SoloVideoVerification;
const record = { id: "saved-round" } as SoloPlayRecord;
function harness() {
  let owner: SoloPlayOwner | null = { ...videoOwner };
  const check = deferred<SoloVideoVerification>(), saved = deferred<SoloPlayRecord>();
  const released = jest.fn();
  const retain = jest.fn(() => released);
  const verify = jest.fn((_input: Parameters<Parameters<typeof createSoloSubmissionJobs>[0]["verify"]>[0]) => check.promise);
  const save = jest.fn(() => saved.promise);
  const jobs = createSoloSubmissionJobs({ owner: () => owner, retain, verify, save });
  const input = { recording: videoRecording(), owner: { ...videoOwner }, videoDurationMs: 23500 };
  return { jobs, check, saved, released, retain, verify, save, input,
    changeOwner(value: SoloPlayOwner | null, sync = true) { owner = value; if (sync) jobs.syncOwner(); } };
}

test("submit retains immediately, deduplicates, and does not claim sent before upload completes", async () => {
  const h = harness();
  const id = h.jobs.submit(h.input);
  expect(h.retain).toHaveBeenCalledWith(h.input.recording.id, h.input.recording.uri);
  expect(h.jobs.submit(h.input)).toBe(id);
  expect(h.jobs.getSnapshot()[0]).toMatchObject({ phase: "preparing", uploadStarted: false, sent: false });
  await flush();
  expect(h.verify).toHaveBeenCalledTimes(1);
  const verifyInput = h.verify.mock.calls[0][0];
  verifyInput.onProgress("uploading");
  expect(h.jobs.getSnapshot()[0]).toMatchObject({ phase: "uploading", uploadStarted: true, sent: false });
  verifyInput.onProgress("checking");
  expect(h.jobs.getSnapshot()[0]).toMatchObject({ phase: "analyzing", uploadStarted: true, sent: true });
  expect(h.released).not.toHaveBeenCalled();
});

test("leaving review while uploading does not cancel work; ready waits for saving", async () => {
  const h = harness();
  const unsubscribe = h.jobs.subscribe(jest.fn());
  h.jobs.submit(h.input); await flush();
  const transport = h.verify.mock.calls[0][0];
  transport.onProgress("uploading");
  unsubscribe(); // Review now leaves before upload completion; owner remains the same.
  expect(transport.isCurrent()).toBe(true);
  expect(h.jobs.getSnapshot()[0]).toMatchObject({ uploadStarted: true, sent: false });
  expect(h.released).not.toHaveBeenCalled();
  h.check.resolve(receipt); await flush();
  expect(h.jobs.getSnapshot()[0]).toMatchObject({ phase: "saving", uploadStarted: true, sent: true });
  expect(h.save).toHaveBeenCalledWith(expect.objectContaining({ id: h.input.recording.id }), videoOwner, 23500, expect.any(Function), receipt);
  expect(h.released).not.toHaveBeenCalled();
  h.saved.resolve(record); await flush();
  expect(h.jobs.getSnapshot()[0]).toMatchObject({ phase: "ready", recordId: record.id, sent: true });
  expect(h.released).toHaveBeenCalledTimes(1);
});

test("a fast or cached receipt marks sent even when upload progress callback is absent", async () => {
  const h = harness();
  h.jobs.submit(h.input); await flush(); h.check.resolve(receipt); await flush();
  expect(h.jobs.getSnapshot()[0]).toMatchObject({ phase: "saving", uploadStarted: true, sent: true });
});

test("an immediate upload failure preserves handoff without claiming the video was sent", async () => {
  const h = harness();
  h.jobs.submit(h.input); await flush();
  h.verify.mock.calls[0][0].onProgress("uploading");
  h.check.reject(new Error("Connection lost")); await flush();
  // React may only render this last snapshot, skipping the brief uploading stage.
  expect(h.jobs.getSnapshot()[0]).toMatchObject({ phase: "error", uploadStarted: true, sent: false });
  expect(h.released).not.toHaveBeenCalled();
  expect(h.save).not.toHaveBeenCalled();
});

test("pre-upload failure keeps review in place and never marks a background handoff", async () => {
  const h = harness();
  h.jobs.submit(h.input); await flush();
  h.check.reject(new Error("Sign in again")); await flush();
  expect(h.jobs.getSnapshot()[0]).toMatchObject({ phase: "error", uploadStarted: false, sent: false });
  expect(h.released).not.toHaveBeenCalled();
});

test("network failure retains clip and retries verification exactly once", async () => {
  const h = harness();
  const id = h.jobs.submit(h.input); await flush();
  h.check.reject(new Error("Connection lost")); await flush();
  expect(h.jobs.getSnapshot()[0]).toMatchObject({ phase: "error", error: "Connection lost", sent: false });
  expect(h.released).not.toHaveBeenCalled();
  const retry = deferred<SoloVideoVerification>();
  h.verify.mockImplementation(() => retry.promise);
  h.jobs.retry(id); h.jobs.retry(id); await flush();
  expect(h.verify).toHaveBeenCalledTimes(2);
  expect(h.retain).toHaveBeenCalledTimes(1);
  retry.resolve(receipt); h.saved.resolve(record); await flush();
  expect(h.jobs.getSnapshot()[0].phase).toBe("ready");
});

test("save failure retries only saving and never spends a second API check", async () => {
  const h = harness();
  const id = h.jobs.submit(h.input); await flush(); h.check.resolve(receipt); await flush();
  h.saved.reject(new Error("Disk unavailable")); await flush();
  expect(h.jobs.getSnapshot()[0]).toMatchObject({ phase: "error", sent: true });
  expect(h.released).not.toHaveBeenCalled();
  h.save.mockResolvedValueOnce(record);
  h.jobs.retry(id); await flush();
  expect(h.verify).toHaveBeenCalledTimes(1);
  expect(h.save).toHaveBeenCalledTimes(2);
  expect(h.jobs.getSnapshot()[0].phase).toBe("ready");
});

test("late progress from a failed attempt cannot change a retry or completed notice", async () => {
  const h = harness();
  const id = h.jobs.submit(h.input); await flush();
  const previous = h.verify.mock.calls[0][0];
  h.check.reject(new Error("offline")); await flush();
  previous.onProgress("checking");
  expect(h.jobs.getSnapshot()[0]).toMatchObject({ phase: "error", sent: false });
  const next = deferred<SoloVideoVerification>();
  h.verify.mockImplementation(() => next.promise);
  h.jobs.retry(id); await flush();
  previous.onProgress("checking");
  expect(h.jobs.getSnapshot()[0]).toMatchObject({ phase: "preparing", sent: false });
  next.resolve(receipt); h.saved.resolve(record); await flush();
  h.verify.mock.calls[1][0].onProgress("uploading");
  expect(h.jobs.getSnapshot()[0].phase).toBe("ready");
});

test("owner switch hides work immediately and releases only after pending transport settles", async () => {
  const h = harness();
  h.jobs.submit(h.input); await flush();
  const guard = h.verify.mock.calls[0][0].isCurrent;
  h.changeOwner({ userId: "other", dogId: "other-dog" });
  expect(guard()).toBe(false);
  expect(h.jobs.getSnapshot()).toEqual([]);
  expect(h.released).not.toHaveBeenCalled();
  h.check.resolve(receipt); await flush();
  expect(h.save).not.toHaveBeenCalled();
  expect(h.released).toHaveBeenCalledTimes(1);
  h.changeOwner(videoOwner);
  expect(h.jobs.getSnapshot()).toEqual([]);
});

test("owner guard blocks writes even before provider owner cleanup effect runs", async () => {
  const h = harness();
  h.jobs.submit(h.input); await flush();
  h.changeOwner(null, false);
  h.check.resolve(receipt); await flush();
  expect(h.save).not.toHaveBeenCalled();
  expect(h.released).toHaveBeenCalledTimes(1);
});

test("owner change while local save commits never publishes old owner's ready notice", async () => {
  const h = harness();
  h.jobs.submit(h.input); await flush(); h.check.resolve(receipt); await flush();
  h.changeOwner(null);
  expect(h.released).not.toHaveBeenCalled();
  h.saved.resolve(record); await flush();
  expect(h.jobs.getSnapshot()).toEqual([]);
  expect(h.released).toHaveBeenCalledTimes(1);
});

test("dismissing a pending job invalidates it without deleting its still-open video", async () => {
  const h = harness();
  const id = h.jobs.submit(h.input); await flush();
  h.jobs.dismiss(id);
  expect(h.jobs.getSnapshot()).toEqual([]);
  expect(h.verify.mock.calls[0][0].isCurrent()).toBe(false);
  expect(h.released).not.toHaveBeenCalled();
  h.check.reject(new Error("cancelled")); await flush();
  expect(h.released).toHaveBeenCalledTimes(1);
});

test("dismissing failed jobs releases clip; dismissing ready notices does not re-save", async () => {
  const h = harness();
  const id = h.jobs.submit(h.input); await flush();
  h.check.reject(new Error("offline")); await flush();
  h.jobs.dismiss(id); h.jobs.dismiss(id);
  expect(h.released).toHaveBeenCalledTimes(1);
  expect(h.jobs.getSnapshot()).toEqual([]);
});

test("submit snapshots settings and rejects conflicting duplicate review settings", async () => {
  const h = harness();
  h.jobs.submit(h.input);
  h.input.recording.hold!.stance = "down";
  expect(() => h.jobs.submit(h.input)).toThrow("different review settings");
  await flush();
  expect(h.verify.mock.calls[0][0].recording.hold!.stance).toBe("sit");
});

test("wrong owner fails before leasing or uploading; missing lease fails without a dangling job", () => {
  const h = harness();
  expect(() => h.jobs.submit({ ...h.input, owner: { userId: "other", dogId: "other" } })).toThrow("Switch back");
  expect(h.retain).not.toHaveBeenCalled();
  h.retain.mockImplementation(() => { throw new Error("missing clip"); });
  expect(() => h.jobs.submit(h.input)).toThrow("missing clip");
  expect(h.jobs.getSnapshot()).toEqual([]);
});

test("multiple rounds stay independent and completed notice dismissal preserves other work", async () => {
  const h = harness();
  const first = h.jobs.submit(h.input);
  const second = h.jobs.submit({ ...h.input, recording: videoRecording("solo-test-two") });
  await flush();
  expect(h.jobs.getSnapshot()).toHaveLength(2);
  expect(h.verify).toHaveBeenCalledTimes(2);
  h.check.resolve(receipt); h.saved.resolve(record); await flush();
  expect(h.jobs.getSnapshot().map(job => job.phase)).toEqual(["ready", "ready"]);
  h.jobs.dismiss(first);
  expect(h.jobs.getSnapshot().map(job => job.id)).toEqual([second]);
  expect(h.save).toHaveBeenCalledTimes(2);
});

test("published snapshots are immutable and only change when a job changes", async () => {
  const h = harness();
  const empty = h.jobs.getSnapshot();
  expect(h.jobs.getSnapshot()).toBe(empty);
  h.jobs.submit(h.input); await flush();
  const before = h.jobs.getSnapshot();
  expect(Object.isFrozen(before)).toBe(true);
  expect(Object.isFrozen(before[0])).toBe(true);
  h.verify.mock.calls[0][0].onProgress("checking");
  expect(h.jobs.getSnapshot()).not.toBe(before);
  expect(before[0].sent).toBe(false);
});
