/*
 * Attribution models: how one order's revenue is shared between its touchpoints.
 * Every split is done in whole cents with the largest-remainder method, so the shares
 * of an order always add up to its revenue exactly.
 */
import type { Channel } from "./channels";

export const MODELS = ["first_click", "last_click", "last_non_direct", "linear", "position_based"] as const;
export type Model = (typeof MODELS)[number];

export const MODEL_NAMES: Record<Model, string> = {
  first_click: "First click",
  last_click: "Last click",
  last_non_direct: "Last non-direct click",
  linear: "Linear",
  position_based: "Position-based (40/20/40)",
};

export const MODEL_HINTS: Record<Model, string> = {
  first_click: "All credit to the first touchpoint in the lookback window: what brought the buyer in.",
  last_click: "All credit to the session the order was placed in (or the last one before it).",
  last_non_direct: "All credit to the last touchpoint that was not direct; direct only when every touchpoint was direct.",
  linear: "Credit shared equally between every touchpoint.",
  position_based: "40 % to the first touchpoint, 40 % to the last, the remaining 20 % shared between those in between.",
};

export const isModel = (v: unknown): v is Model => typeof v === "string" && (MODELS as readonly string[]).includes(v);

/** Relative weights of each touchpoint (oldest first) under `model`. They sum to 1; empty for no touchpoints. */
export function modelWeights(model: Model, channels: readonly Channel[]): number[] {
  const n = channels.length;
  if (n === 0) return [];
  const one = (i: number) => channels.map((_, k) => (k === i ? 1 : 0));
  switch (model) {
    case "first_click":
      return one(0);
    case "last_click":
      return one(n - 1);
    case "last_non_direct": {
      for (let i = n - 1; i >= 0; i--) if (channels[i] !== "direct") return one(i);
      return one(n - 1);
    }
    case "linear":
      return channels.map(() => 1 / n);
    case "position_based": {
      if (n === 1) return [1];
      if (n === 2) return [0.5, 0.5];
      return channels.map((_, k) => (k === 0 || k === n - 1 ? 0.4 : 0.2 / (n - 2)));
    }
  }
}

/**
 * Splits `totalCents` (an integer, may be negative) by `weights` into integers that add up
 * to it exactly: each part gets the floor of its share, and the cents left over go to the
 * parts with the largest remainders (earlier parts first on a tie).
 */
export function allocateCents(totalCents: number, weights: readonly number[]): number[] {
  if (!Number.isInteger(totalCents)) throw new Error("allocateCents needs whole cents");
  if (weights.length === 0) return [];
  const sum = weights.reduce((s, w) => s + w, 0);
  if (!(sum > 0)) throw new Error("weights must add up to more than 0");
  const sign = totalCents < 0 ? -1 : 1;
  const abs = Math.abs(totalCents);
  const exact = weights.map((w) => (abs * w) / sum);
  const parts = exact.map((x) => Math.floor(x + 1e-9));
  let left = abs - parts.reduce((s, p) => s + p, 0);
  const order = exact.map((x, i) => ({ i, r: x - parts[i]! })).sort((a, b) => b.r - a.r || a.i - b.i);
  for (let k = 0; left > 0; k = (k + 1) % order.length, left--) parts[order[k]!.i]! += 1;
  return parts.map((p) => (p === 0 ? 0 : p * sign));
}

/** Money to whole cents. */
export const toCents = (n: number) => Math.round(n * 100);
