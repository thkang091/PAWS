import type { DuelTurnGameId } from "../duel/duelTurn";

export type DuelGameRules = { steps: string[]; winning: string; notes: string[] };

/** Written from supabase/functions/_shared/duel-live-rules.ts, which decides every turn. Change them together. */
export const DUEL_GAME_RULES: Record<DuelTurnGameId, DuelGameRules> = {
  "one-more": {
    steps: [
      "The first player chooses Sit, Down or Stand, and their dog does it.",
      "The next player’s dog repeats every move in order, then does one more that they add.",
      "Keep taking turns until a dog misses or the chain reaches 6 moves. Then the next set starts.",
    ],
    winning: "When a dog misses, the other player gets 1 point. Nobody scores for a full chain of 6. Most points after 2 sets wins, and equal points is a tie.",
    notes: [
      "The move you add can’t be the same as the one before it.",
      "Your dog has 5 seconds to leave the pose they start in. After that, staying in it is a miss.",
      "Keep each pose until its check appears.",
      "Who goes first is random, then switches for set 2.",
      "If the camera can’t follow a turn, you get one more try. If that is unclear too, the game ends without a winner.",
    ],
  },
  "just-right": {
    steps: [
      "You both get the same target, from 3 to 8 seconds. Your host chooses Sit or Down before round 1.",
      "Start with your dog standing. On the cue, ask for the pose.",
      "Count in your head from when your dog takes the pose, then release them when you think time is up.",
    ],
    winning: "The hold closest to the target gets 1 point. If it’s less than 1 second closer, or too close to call, you get half a point each. Most points after 3 rounds wins.",
    notes: [
      "There’s no timer on screen while you hold.",
      "Times stay hidden until you’ve both had a turn.",
      "If the camera can’t follow a hold, you get one more try. If that is unclear too, nobody scores that round.",
    ],
  },
  pawrange: {
    steps: [
      "Get your dog to hold something in their mouth.",
      "Show the whole object and your dog’s face, then tap Verify to take a photo.",
      "Take turns until you’ve each had 3.",
    ],
    winning: "Each object’s size is estimated from the photo as S, M, L or XL. Only your largest one counts, and the bigger one wins. Too close to tell apart is a tie.",
    notes: [
      "Your dog has to hold it without your help.",
      "An unclear photo doesn’t use up your turn. Try another one.",
      "Skipping uses your turn without an object.",
      "You each need at least one verified object, or there’s no winner.",
    ],
  },
};
