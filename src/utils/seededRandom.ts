/**
 * Deterministic 32-bit PRNG (Mulberry32) used to guarantee synchronized boards,
 * puzzle layouts, fruit waves, and pipe courses across multiplayer peers.
 */
export function createSeededRng(seedInput?: number): () => number {
  let a = (seedInput && Number.isFinite(seedInput) ? Math.floor(seedInput) : 0x6d2b79f5) >>> 0;
  if (a === 0) a = 0x6d2b79f5;
  return function nextRandom(): number {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function seededShuffle<T>(items: readonly T[], rng: () => number): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}
