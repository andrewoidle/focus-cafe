// Seeded randomness, so a sim run can be repeated.

export function rng(seed: number): () => number {
  // Scramble the seed and warm up: xorshift from a small seed gives tiny numbers for its first several draws
  // (which made one neighbor fidget every few seconds).
  let s = Math.imul((seed ^ 0x9e3779b9) >>> 0, 0x85ebca6b) >>> 0 || 1;
  for (let i = 0; i < 12; i++) {
    s ^= s << 13;
    s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5;
    s >>>= 0;
  }
  return () => {
    s ^= s << 13;
    s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5;
    s >>>= 0;
    return s / 4294967296;
  };
}
