import { applyStep, writeSum, type Op } from "./equation";
import { showNumber } from "./fractions";
import { isReasonableStep, reasonKey } from "./reasonable";

export type Solution = { tiles: number[]; ops: Op[] };

/** A solution written out in full, given the values its tiles stand for: `(9+7)÷2=8`. */
export const writeSolution = (values: readonly number[], { tiles, ops }: Solution, target: number): string => {
  const placed = tiles.map((index) => values[index] ?? 0);
  return `${writeSum(placed, ops)}=${showNumber(target)}`;
};

type Frontier = { total: number; tiles: number[]; ops: Op[] };

type Candidate = { index: number; value: number };

type Rules = { grain: number; reasonable: boolean };

/** The sum with one more tile on it, or null if that step is not allowed. */
const grow = (node: Frontier, { index, value }: Candidate, op: Op, { grain, reasonable }: Rules): Frontier | null => {
  if (reasonable && !isReasonableStep(node.ops, node.total, { op, value })) return null;
  const total = applyStep(node.total, { op, value }, grain);
  return total === null ? null : { total, tiles: [...node.tiles, index], ops: [...node.ops, op] };
};

const extend = (node: Frontier, candidates: readonly Candidate[], ops: readonly Op[], rules: Rules): Frontier[] =>
  candidates
    .filter(({ index }) => !node.tiles.includes(index))
    .flatMap((candidate) => ops.flatMap((op) => grow(node, candidate, op, rules) ?? []));

const dedupe = (nodes: Frontier[], { reasonable }: Rules): Frontier[] => {
  const seen = new Set<string>();
  return nodes.filter((node) => {
    const tiles = [...node.tiles].sort((a, b) => a - b).join(",");
    const key = `${node.total}|${tiles}${reasonable ? `|${reasonKey(node.ops)}` : ""}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};

/**
 * Shortest exact way to reach `target` from `values` (tile indices), optionally continuing an
 * equation already started with `prefix`. Breadth-first, so fewer tiles always wins. With
 * `reasonable` it only finds sums a player could be expected to see.
 */
export const solve = (
  values: readonly number[],
  ops: readonly Op[],
  target: number,
  options: {
    minTiles?: number;
    maxTiles?: number;
    prefix?: Solution;
    exclude?: readonly number[];
    grain?: number;
    reasonable?: boolean;
  } = {},
): Solution | null => {
  const minTiles = options.minTiles ?? 2;
  const maxTiles = Math.min(options.maxTiles ?? 4, values.length);
  const excluded = new Set(options.exclude ?? []);
  const candidates = values.flatMap((value, index) => (excluded.has(index) ? [] : [{ index, value }]));
  const prefix = options.prefix;
  const rules: Rules = { grain: options.grain ?? 1, reasonable: options.reasonable ?? false };

  const start: Frontier[] = prefix?.tiles.length
    ? prefixStart(values, prefix, rules)
    : candidates.map(({ index, value }) => ({ total: value, tiles: [index], ops: [] }));

  const search = (frontier: Frontier[]): Solution | null => {
    if (frontier.length === 0) return null;
    const depth = frontier[0]?.tiles.length ?? 0;
    if (depth >= minTiles) {
      const hit = frontier.find((node) => node.total === target);
      if (hit) return { tiles: hit.tiles, ops: hit.ops };
    }
    if (depth >= maxTiles) return null;
    return search(
      dedupe(
        frontier.flatMap((node) => extend(node, candidates, ops, rules)),
        rules,
      ),
    );
  };
  return search(start);
};

/** The single node an equation already on the board starts from, or nothing if it breaks the rules. */
const prefixStart = (values: readonly number[], prefix: Solution, rules: Rules): Frontier[] => {
  const [firstIndex, ...rest] = prefix.tiles;
  const first = firstIndex === undefined ? undefined : values[firstIndex];
  if (firstIndex === undefined || first === undefined) return [];
  const node = rest.reduce<Frontier | null>(
    (sofar, index, i) => {
      const value = values[index];
      const op = prefix.ops[i];
      return sofar === null || value === undefined || op === undefined
        ? null
        : grow(sofar, { index, value }, op, rules);
    },
    { total: first, tiles: [firstIndex], ops: [] },
  );
  return node ? [node] : [];
};
