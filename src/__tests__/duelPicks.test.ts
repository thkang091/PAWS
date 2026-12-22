import { parseDuelPicks } from "@/features/game/flow/duelPicks";

describe("parseDuelPicks", () => {
  it("reads each player's pick", () => {
    expect(parseDuelPicks({ host: [{ game: "one-more" }], guest: [{ game: "pawrange" }] })).toEqual({ host: "one-more", guest: "pawrange" });
  });
  it("uses the latest entry after a reconnect", () => {
    expect(parseDuelPicks({ host: [{ game: "one-more" }, { game: "just-right" }] })).toEqual({ host: "just-right" });
    expect(parseDuelPicks({ host: [{ game: "one-more" }, { game: null }] })).toEqual({});
  });
  it("ignores empty, unknown and paused games", () => {
    expect(parseDuelPicks({ a: [], b: [{}], c: [{ game: "chess" }], d: [{ game: "rock-paper-woof" }] })).toEqual({});
  });
});
