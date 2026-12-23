// How much of the computer Stockfish may use. Three choices, worked out from
// how many cores this computer has and how much memory it reports.
const cores = Math.max(1, navigator.hardwareConcurrency || 4);
const smallMemory = (navigator.deviceMemory || 8) <= 4;
const between = (lo, hi, v) => Math.max(lo, Math.min(hi, Math.floor(v)));

// threads: cores used while thinking. hash: MB of scratch memory.
// think: the longest a "Best move" search may take, in milliseconds.
export const POWERS = [
  { name: "Cool & quiet", note: "Barely uses your computer", threads: between(1, 2, cores / 4), hash: 32, think: 1500 },
  // never more than half the cores, and never more than 4
  { name: "Balanced", note: "Strong, and your computer stays fast", threads: between(1, 4, cores / 2), hash: smallMemory ? 32 : 64, think: 3000 },
  // still leaves a quarter of the cores (at least one) for everything else
  { name: "Full blast", note: "Strongest. The fan may get loud", threads: between(1, 16, cores - Math.max(1, cores / 4)), hash: smallMemory ? 64 : 256, think: 6000 },
];
export const DEFAULT_POWER = 1;

// One honest line for the settings screen: "Uses 4 of your 16 cores, for 3 seconds at most"
export const powerFacts = (i) => {
  const p = POWERS[i] || POWERS[DEFAULT_POWER];
  return `Uses ${p.threads} of your ${cores} core${cores === 1 ? "" : "s"}, for ${p.think / 1000} seconds at most`;
};
