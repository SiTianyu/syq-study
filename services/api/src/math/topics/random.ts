/** Returns a number in [0, 1), like Math.random. */
export type Rng = () => number;

/** mulberry32: tiny seeded generator so tests can reproduce a question. */
export function seededRng(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function randInt(rng: Rng, min: number, max: number): number {
  return min + Math.floor(rng() * (max - min + 1));
}

export function pick<T>(rng: Rng, list: readonly T[]): T {
  return list[Math.floor(rng() * list.length)]!;
}

export const CHILD_NAMES = ['小明', '小红', '小丽', '小刚', '小华', '小军', '小美', '小亮'] as const;

export function pickTwoNames(rng: Rng): [string, string] {
  const first = pick(rng, CHILD_NAMES);
  const second = pick(
    rng,
    CHILD_NAMES.filter((n) => n !== first),
  );
  return [first, second];
}
