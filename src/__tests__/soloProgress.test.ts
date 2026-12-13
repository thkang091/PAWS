import { summarizeSoloProgress } from "../features/game/flow/soloProgress";
import type { SoloPlayRecord } from "../features/game/flow/soloPlayRecords";

jest.mock("../features/game/flow/soloScore100", () => ({
  scoreSoloVideo: (_context: unknown, assessment: { points: number | null }) => ({ points: assessment.points, maximum: 100 }),
}));

const record = (id: string, gameId: SoloPlayRecord["gameId"], recordedAt: string, points?: number | null) => ({
  id, gameId, recordedAt, verificationStatus: points == null ? "unverified" : "verified",
  verification: points === undefined ? undefined : { context: {}, assessment: { points } },
}) as unknown as SoloPlayRecord;

describe("summarizeSoloProgress", () => {
  const now = Date.parse("2026-12-13T12:00:00.000Z");

  it("is empty with no records", () => {
    expect(summarizeSoloProgress([], now)).toEqual({ byGame: {}, totalPlays: 0, weekPlays: 0, best: null, latest: null });
  });

  it("counts plays, keeps the best score per game and overall, and finds the latest play", () => {
    const records = [
      record("a", "trick-combo", "2026-12-12T10:00:00.000Z", 40),
      record("b", "trick-combo", "2026-12-01T10:00:00.000Z", 72),
      record("c", "spot-sprint", "2026-12-13T09:00:00.000Z"),
      record("d", "spot-sprint", "2026-12-10T09:00:00.000Z", null),
    ];
    const progress = summarizeSoloProgress(records, now);
    expect(progress.totalPlays).toBe(4);
    expect(progress.weekPlays).toBe(3);
    expect(progress.best).toBe(72);
    expect(progress.latest?.id).toBe("c");
    expect(progress.byGame["trick-combo"]).toEqual({ plays: 2, best: 72, lastAt: "2026-12-12T10:00:00.000Z" });
    expect(progress.byGame["spot-sprint"]).toEqual({ plays: 2, best: null, lastAt: "2026-12-13T09:00:00.000Z" });
    expect(progress.byGame["longest-sit"]).toBeUndefined();
  });

  it("does not count a future-dated record as this week", () => {
    expect(summarizeSoloProgress([record("x", "longest-sit", "2026-12-20T00:00:00.000Z", 10)], now).weekPlays).toBe(0);
  });
});
