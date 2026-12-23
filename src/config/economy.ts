/** Silver is earned in Train and Care and spent on game entries; gold comes back at ten silver to one. SQL decides. */
export const DAILY_SILVER = { training: 30, careRoutine: 10, careDay: 20 } as const;
export const SOLO_ENTRY = { silver: 50, gold: 5 } as const;

export const CHALLENGE_GAME_ECONOMY = {
  easy: {
    silverCoinEntryCost: 10,
    goldCoinPassReward: 1,
    bonusXp: 10,
  },
  medium: {
    silverCoinEntryCost: 20,
    goldCoinPassReward: 2,
    bonusXp: 20,
  },
  hard: {
    silverCoinEntryCost: 35,
    goldCoinPassReward: 3,
    bonusXp: 35,
  },
  featured: {
    silverCoinEntryCost: 50,
    goldCoinPassReward: 5,
    bonusXp: 50,
  },
} as const;

export type ChallengeGameDifficulty = keyof typeof CHALLENGE_GAME_ECONOMY;

export const getChallengeGameEconomy = (difficulty: ChallengeGameDifficulty) =>
  CHALLENGE_GAME_ECONOMY[difficulty];
