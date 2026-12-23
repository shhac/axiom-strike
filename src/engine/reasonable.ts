import { isLoose, type Op, type Step } from "./equation";

const TIMES_TABLE = 12;
const MOST_NUMBERS = 3;
/** Adding and taking away can be done in any order, so one more number stays within sight. */
const MOST_LOOSE_NUMBERS = 4;

/** `a × b` as a child learns it: a times-table fact up to 12, or anything times one. */
export const isTableFact = (a: number, b: number) => a === 1 || b === 1 || (a <= TIMES_TABLE && b <= TIMES_TABLE);

/** Whether a times or divide put next would need brackets round everything so far. */
const endsLoose = (ops: readonly Op[]): boolean => {
  const last = ops.at(-1);
  return last !== undefined && isLoose(last);
};

const isFact = (total: number, { op, value }: Step): boolean => {
  if (op === "×") return isTableFact(total, value);
  if (op === "÷") return isTableFact(total / value, value);
  return true;
};

/**
 * Whether a player could be expected to spot this next step of a sum that has used `ops` to reach
 * `total`. Plenty of sums are right but nobody would see them, like `(35÷5+5)÷4`: one that divides
 * what is in brackets, a times or divide outside the tables, or more than a few numbers is never
 * expected. Multiplying brackets is easier to see: `(2+4)×4` is only `6×4` with the six still to make.
 */
export const isReasonableStep = (ops: readonly Op[], total: number, step: Step): boolean => {
  const most = isLoose(step.op) && ops.every(isLoose) ? MOST_LOOSE_NUMBERS : MOST_NUMBERS;
  const dividesBrackets = step.op === "÷" && endsLoose(ops);
  return ops.length + 1 < most && !dividesBrackets && isFact(total, step);
};

/**
 * What `isReasonableStep` goes by in the signs so far. Two ways to the same total from the same
 * tiles can only be treated as one if these match, or a search would lose sums that are allowed.
 */
export const reasonKey = (ops: readonly Op[]): string => `${ops.every(isLoose)}|${endsLoose(ops)}`;
