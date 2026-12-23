import { applyStep, type Op } from "../src/engine/equation";
import { LEVELS, TIERS, tuneLevel, type Level } from "../src/engine/levels";

/** Every level as it can actually be played: at its own numbers, and one band easier and harder. */
export const TUNED = LEVELS.flatMap((level) =>
  TIERS.map((tier) => ({ name: `${level.id} ${tier}`, level: tuneLevel(level, tier) })),
);

/** Every fractions level at every tier. */
export const fractionLevels = (): Level[] =>
  LEVELS.filter((level) => level.region === "frac").flatMap((level) => TIERS.map((tier) => tuneLevel(level, tier)));

/** True if every target has its own two-tile exact answer, with no tile shared between them. */
export const separateAnswers = (
  hand: readonly number[],
  ops: readonly Op[],
  targets: readonly number[],
  used: readonly number[],
  grain: number,
): boolean => {
  const [target, ...rest] = targets;
  if (target === undefined) return true;
  const free = hand.flatMap((_, index) => (used.includes(index) ? [] : [index]));
  return free.some((i) =>
    free.some(
      (j) =>
        i !== j &&
        ops.some((op) => applyStep(hand[i]!, { op, value: hand[j]! }, grain) === target) &&
        separateAnswers(hand, ops, rest, [...used, i, j], grain),
    ),
  );
};
