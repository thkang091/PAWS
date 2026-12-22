import { AVAILABLE_DUEL_GAMES } from "../features/game/duel/duelFlow";
import { DUEL_GAME_RULES } from "../features/game/flow/duelGameRules";
import { createDuelLiveState, JUST_RIGHT_MARGIN_MS, ONE_MORE_START_GRACE_MS } from "../../supabase/functions/_shared/duel-live-rules";
import type { DuelLiveSeed } from "../../supabase/functions/_shared/duel-live-contract";

const seed = (gameId: DuelLiveSeed["gameId"]) => ({ roomId: "room", launchId: "launch", gameId, hostUserId: "a", players: [
  { userId: "a", dogId: "da", name: "Mochi", slot: 1 }, { userId: "b", dogId: "db", name: "Bori", slot: 2 },
] }) as DuelLiveSeed;
const start = (gameId: DuelLiveSeed["gameId"], pick: (max: number) => number = () => 0) =>
  createDuelLiveState(seed(gameId), "dev", { now: 0, id: () => "id", randomInt: pick });
const words = (gameId: keyof typeof DUEL_GAME_RULES) => Object.values(DUEL_GAME_RULES[gameId]).flat().join(" ");

describe("Duel rules shown before a game", () => {
  it("covers every game a room can pick", () => {
    for (const game of AVAILABLE_DUEL_GAMES) expect(DUEL_GAME_RULES[game.id].steps.length).toBeGreaterThan(0);
  });

  it("states the same limits the game engine uses", () => {
    const oneMore = start("one-more");
    expect(words("one-more")).toContain(`after ${oneMore.setCount} sets`);
    expect(words("one-more")).toContain(`reaches ${oneMore.config.maxChainLength} moves`);

    expect(words("one-more")).toContain(`has ${ONE_MORE_START_GRACE_MS / 1000} seconds to leave`);
    expect(words("just-right")).toContain(`less than ${JUST_RIGHT_MARGIN_MS / 1000} second closer`);

    const shortest = start("just-right").internal.targets[0];
    const longest = start("just-right", max => max - 1).internal.targets[0];
    expect(words("just-right")).toContain(`from ${shortest} to ${longest} seconds`);
    expect(words("just-right")).toContain(`after ${start("just-right").roundCount} rounds`);

    expect(words("pawrange")).toContain(`each had ${start("pawrange").roundCount}`);
  });
});
