// Small seeded pseudo-random generator (mulberry32). A run stores its seed in the
// frozen configuration so the source of its randomness is declared; the brief does
// not require deterministic replay and the application never re-runs a stored run.
export function createRng(seed) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const normal = () => {
    let u = 0;
    while (u === 0) u = next();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * next());
  };
  const poisson = (lambda) => {
    if (lambda <= 0) return 0;
    if (lambda > 60) return Math.max(0, Math.round(lambda + Math.sqrt(lambda) * normal()));
    const limit = Math.exp(-lambda);
    let k = 0;
    let p = 1;
    do { k += 1; p *= next(); } while (p > limit);
    return k - 1;
  };
  /** Picks an index from non-negative weights; returns -1 when all weights are zero. */
  const pickIndex = (weights) => {
    let total = 0;
    for (const w of weights) total += w;
    if (total <= 0) return -1;
    let r = next() * total;
    for (let i = 0; i < weights.length; i += 1) {
      r -= weights[i];
      if (r < 0) return i;
    }
    return weights.length - 1;
  };
  return { next, normal, poisson, pickIndex, chance: (p) => next() < p };
}
