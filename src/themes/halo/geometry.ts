/**
 * Halo ring maths, shared by the overview ring, the order ring and the welcome ring.
 * Revenue is the whole circle (fraction 1). Costs are carved away one after another,
 * starting just before 12 o'clock and working anticlockwise; what is left from
 * 12 o'clock clockwise is profit. When costs exceed revenue the costs fill the
 * circle (scaled) and `loss` says how far past revenue they went.
 */
export interface RingArcs {
  /** Fraction of the circle still lit as profit, from 12 o'clock clockwise. */
  profit: number;
  /** One arc per cost, as [start, end] fractions of the circle. */
  segs: { start: number; end: number }[];
  /** Loss as a fraction of revenue, capped at 1 (0 when profitable). */
  loss: number;
}

const clamp = (x: number) => Math.min(1, Math.max(0, x));
/** Ease in-out cubic: each slice is cut with a soft start and a soft landing. */
export const easeInOut = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);

/**
 * @param revenue net revenue (the whole circle)
 * @param costs cost amounts as positive numbers, in carve order (negative values count as 0)
 * @param t animation progress 0..1; slices are carved in sequence. 1 = the final state.
 */
export function ringArcs(revenue: number, costs: number[], t = 1): RingArcs {
  const vals = costs.map((c) => (Number.isFinite(c) && c > 0 ? c : 0));
  const total = vals.reduce((a, b) => a + b, 0);
  if (!(revenue > 0)) return { profit: 0, segs: vals.map(() => ({ start: 1, end: 1 })), loss: 0 };
  const losing = total > revenue;
  const fr = vals.map((v) => (losing ? v / total : v / revenue));
  const n = Math.max(1, fr.length);
  let a = 1;
  const segs = fr.map((f, i) => {
    const part = f * easeInOut(clamp(t * n - i));
    const seg = { start: a - part, end: a };
    a -= part;
    return seg;
  });
  const loss = losing ? clamp((total - revenue) / revenue) * easeInOut(clamp(t * n - (n - 1))) : 0;
  return { profit: a > 1e-9 ? a : 0, segs, loss };
}

/** Revenue minus what has been carved so far: the figure the centre counts down through. */
export function ringValue(revenue: number, costs: number[], t: number): number {
  const vals = costs.map((c) => (Number.isFinite(c) && c > 0 ? c : 0));
  const n = Math.max(1, vals.length);
  return vals.reduce((left, v, i) => left - v * easeInOut(clamp(t * n - i)), revenue);
}
