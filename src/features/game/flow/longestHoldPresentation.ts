// Display observed intervals conservatively, without rounding a record upward.
export const formatHoldTime = (ms: number) => `${(Math.max(0, Math.floor(ms / 100) * 100) / 1000).toFixed(1)}s`;
