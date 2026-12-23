import { aimTarget, bannedNow, opsFor, quiet, reject, withRng, type BattleState, type Step } from "./battleState";
import { emptied, type Tile } from "./board";
import { dealSwap } from "./deal";
import type { Op } from "./equation";
import { solve, writeSolution, type Solution } from "./solver";

/**
 * Tiles thrown away stop counting against the player after a right call, which has judged them, and
 * after an exact answer, which brings a new number those tiles were never there to make.
 */
export const forgiven = (hand: readonly Tile[]): Tile[] =>
  hand.map((tile) => (tile.wasted ? { ...tile, wasted: false } : tile));

/** Hand positions of tiles spent on earlier casts this turn; tiles sitting in the equation are not spent yet. */
const spentTiles = (state: BattleState, options: { wastedCount?: boolean } = {}): number[] =>
  state.hand.flatMap((tile, index) => {
    const spent = tile.used && !state.equation.tiles.includes(tile.id);
    return spent && !(options.wastedCount && tile.wasted) ? [index] : [];
  });

const handValues = (state: BattleState) => state.hand.map((tile) => tile.value);

type Search = { prefix?: Solution; exclude: number[]; reasonable: boolean };

const searchAnswer = (state: BattleState, target: number, options: Search) =>
  solve(handValues(state), opsFor(state), target, { ...options, grain: state.level.grain });

/** An exact answer from the tiles not yet spent this turn that a player could be expected to see, if there is one. */
export const answerLeft = (state: BattleState): Solution | null => {
  const target = aimTarget(state);
  return target === null ? null : searchAnswer(state, target, { exclude: spentTiles(state), reasonable: true });
};

/** An exact answer written out in full. */
const writtenAnswer = (state: BattleState, target: number, options: Search): string | null => {
  const answer = searchAnswer(state, target, options);
  return answer && writeSolution(handValues(state), answer, target);
};

/** Any exact sum of the tiles not yet spent this turn, however hard it would be to see. */
const trickySum = (state: BattleState, target: number): string | null =>
  writtenAnswer(state, target, { exclude: spentTiles(state), reasonable: false });

/**
 * A sum a player could have been expected to make the number with this turn. Tiles thrown away on
 * wrong answers count as if they were still in hand, so wasting tiles never turns a makeable
 * number into a right call.
 */
const fairSum = (state: BattleState, target: number): string | null =>
  writtenAnswer(state, target, { exclude: spentTiles(state, { wastedCount: true }), reasonable: true });

export const hint = (state: BattleState): Step[] => {
  if (state.hints <= 0) return reject(state, "noHints");
  const target = aimTarget(state);
  if (target === null) return reject(state, "noAim");

  const placed = state.equation.tiles.map((tileId) => state.hand.findIndex((tile) => tile.id === tileId));
  const exclude = spentTiles(state);
  const prefix = { tiles: placed, ops: state.equation.ops };
  // A sum that already uses a sign the monster hates cannot be finished; the hint starts over.
  const usable = placed.length > 0 && state.equation.ops.every((op) => opsFor(state).includes(op));
  const continued = usable ? searchAnswer(state, target, { prefix, exclude, reasonable: true }) : null;
  const fresh = continued ?? answerLeft(state);
  if (!fresh) return reject(state, "noExact");

  // If what is on the board cannot lead to the answer, the hint starts the equation over.
  const base = continued ? state : { ...state, ...emptied(state) };
  const tiles = fresh.tiles.flatMap((index) => state.hand[index]?.id ?? []);
  const path: Solution = { tiles, ops: fresh.ops };
  return quiet({ ...base, hints: state.hints - 1, hintPath: path });
};

/** Hand positions of the tiles still free to use. */
const unspentPlaces = (state: BattleState): number[] => state.hand.flatMap((tile, index) => (tile.used ? [] : [index]));

/**
 * Trades every unspent tile for a new one that can help make `target`. New tiles take the places
 * of the ones traded in, so the spent ones do not jump about.
 */
const swapUnspent = (state: BattleState, target: number): BattleState => {
  const places = unspentPlaces(state);
  const [values, seed] = withRng(state, (rng) =>
    dealSwap(rng, state.level, target, places.length, bannedNow(state) ?? undefined),
  );
  const fresh = new Map(
    places.map((place, order): [number, Tile] => [
      place,
      { id: state.nextId + order, value: values[order] ?? 1, used: false },
    ]),
  );
  const hand = state.hand.map((tile, index) => fresh.get(index) ?? tile);
  return { ...state, seed, hand, nextId: state.nextId + places.length };
};

/**
 * The player says it is not fair to be asked for the aimed number with the tiles left. They are
 * right if it cannot be made, or only by a sum nobody would be expected to see, which is then
 * shown rather than calling the number impossible. Being right trades those tiles for new ones
 * that can make it, without the monsters getting a turn, and may be done again: the hand only
 * gets smaller, so it cannot be chained for ever. Being wrong uses up the call for the turn, so
 * it is never a free check, and the sum that was there is only shown once the turn is over.
 */
export const unfair = (state: BattleState): Step[] => {
  if (state.called) return reject(state, "alreadyCalled");
  const target = aimTarget(state);
  if (target === null) return reject(state, "noAim");

  const cleared: BattleState = { ...state, ...emptied(state), hintPath: null };
  const missed = fairSum(cleared, target);
  if (missed !== null) return [{ state: { ...cleared, called: true, missed }, event: { type: "lookAgain" } }];
  const swapped = unspentPlaces(cleared).length;
  const sum = trickySum(cleared, target);
  return [
    {
      state: swapUnspent({ ...cleared, hand: forgiven(cleared.hand) }, target),
      event: sum === null ? { type: "sharpEye", swapped } : { type: "fairEnough", swapped, sum },
    },
  ];
};

/** The tile (and operator) the active hint wants next, if the equation is still on its path. */
export const hintNext = (state: BattleState): { tileId: number; op: Op | null } | null => {
  const path = state.hintPath;
  if (!path) return null;
  const placed = state.equation.tiles;
  const onPath = placed.every((id, index) => path.tiles[index] === id);
  const tileId = path.tiles[placed.length];
  if (!onPath || tileId === undefined) return null;
  const op = placed.length === 0 ? null : (path.ops[placed.length - 1] ?? null);
  return { tileId, op };
};
