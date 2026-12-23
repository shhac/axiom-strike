import { boardTotal, boardTotals, clearBoard, type Board, type Equation, type Tile } from "./board";
import type { Op } from "./equation";
import type { EnemyKind, Level, OpFamily, Quirk } from "./levels";
import { createRng, type Rng } from "./rng";
import type { Solution } from "./solver";

/** Items earned at the campfire and carried into a battle. */
export type Kit = { scrolls: number; potions: number };

export type Intent = { damage: number; remaining: number; turns: number };

export type Enemy = {
  id: number;
  kind: EnemyKind;
  family: OpFamily;
  hp: number;
  maxHp: number;
  weakness: number;
  intent: Intent;
  /** Grows each time this enemy lands a hit nobody tried to parry; its attacks grow with it. */
  rage: number;
  /** What makes it play differently right now; a helmet is lost when it is knocked off. */
  quirk: Quirk | null;
  /** Exact two-number hits a helmet has taken; the second knocks it off. */
  dents: number;
  /** A boss gains a quirk the first time it drops to half health. */
  phased: boolean;
  /** Turns until a lucky monster runs away. Null for every ordinary monster. */
  flees: number | null;
};

export type AimKind = "strike" | "parry";
export type Aim = { enemyId: number; kind: AimKind };

type Phase = "player" | "won" | "lost";

export type BattleState = {
  level: Level;
  seed: number;
  wave: number;
  turn: number;
  phase: Phase;
  heroHp: number;
  enemies: Enemy[];
  hand: Tile[];
  equation: Equation;
  aim: Aim | null;
  hints: number;
  potions: number;
  hintPath: Solution | null;
  /** Whether "Unfair!" has been called wrongly this turn; after that the turn's call is used up. */
  called: boolean;
  /** The sum that proved that call wrong, owed to a player who ends the turn without an exact answer. */
  missed: string | null;
  nextId: number;
  stars: number;
};

export type BattleEvent =
  | { type: "waveStart"; wave: number }
  | { type: "deal" }
  | {
      type: "strike";
      enemyId: number;
      damage: number;
      exact: boolean;
      power: number;
      /** An exact sum that needed brackets, which hits harder for it. */
      brainy: boolean;
      /** What an exact hit did to a helmet, if the monster wore one. */
      helmet?: "dent" | "off";
    }
  | { type: "bossPhase"; enemyId: number; quirk: Quirk }
  | { type: "fled"; enemyId: number }
  | { type: "caught"; enemyId: number }
  | { type: "parry"; enemyId: number; exact: boolean; brainy: boolean; blocked: number; counter: number }
  | { type: "defeated"; enemyId: number }
  | { type: "weaknessShift"; enemyId: number }
  | { type: "enemyAttack"; enemyId: number; damage: number }
  | { type: "healed"; amount: number }
  | { type: "sharpEye"; swapped: number }
  /** The number could be made, but only by a sum nobody would be expected to see. */
  | { type: "fairEnough"; swapped: number; sum: string }
  | { type: "lookAgain" }
  /** The turn ended with no exact answer after a wrong call: this is how that number could have been made. */
  | { type: "couldHave"; sum: string }
  | { type: "won"; stars: number }
  | { type: "lost" }
  | {
      type: "rejected";
      reason:
        | "needOperator"
        | "badStep"
        | "tooShort"
        | "noAim"
        | "noHints"
        | "noExact"
        | "noPotions"
        | "fullHealth"
        | "alreadyCalled"
        | "bannedSign";
    };

/** One beat of the battle: the state to show, and what just happened to get there. */
export type Step = { state: BattleState; event: BattleEvent | null };

export type Action =
  | { type: "tapTile"; tileId: number }
  | { type: "tapOp"; op: Op }
  | { type: "undo" }
  | { type: "clear" }
  | { type: "aim"; aim: Aim }
  | { type: "cast" }
  | { type: "endTurn" }
  | { type: "hint" }
  | { type: "potion" }
  | { type: "unfair" };

export const HERO_MAX_HP = 100;
export const HINTS_PER_LEVEL = 3;
export const POTION_HEAL = 30;

export const NO_KIT: Kit = { scrolls: 0, potions: 0 };

export const living = (state: BattleState) => state.enemies.filter((enemy) => enemy.hp > 0);

export const isLucky = (enemy: Enemy) => enemy.flees !== null;

/** The monsters that have to be beaten to clear the wave; a lucky one is a bonus and never holds it up. */
export const fighters = (state: BattleState) => living(state).filter((enemy) => !isLucky(enemy));

/** The sign a monster will not be struck with. Blocking its attack is never restricted. */
export const bannedOp = (enemy: Enemy | undefined, kind: AimKind): Op | null =>
  kind === "strike" && enemy?.quirk === "noPlus" ? "+" : null;

const aimedEnemy = (state: BattleState) => state.enemies.find((candidate) => candidate.id === state.aim?.enemyId);

/** The sign that cannot be used on what is aimed at right now, if any. */
export const bannedNow = (state: BattleState): Op | null =>
  state.aim ? bannedOp(aimedEnemy(state), state.aim.kind) : null;

/** The signs that may be used on what is aimed at: the single source for building, hints and answer searches. */
export const opsFor = (state: BattleState): readonly Op[] => {
  const banned = bannedNow(state);
  return banned ? state.level.ops.filter((op) => op !== banned) : state.level.ops;
};

export const boardRules = (state: BattleState) => ({ ops: opsFor(state), grain: state.level.grain });

export const lastState = (steps: readonly Step[], fallback: BattleState) => steps.at(-1)?.state ?? fallback;

/** Runs each phase on the state the steps so far ended in, and joins all their steps. */
export const chain = (state: BattleState, ...phases: readonly ((current: BattleState) => Step[])[]): Step[] =>
  phases.reduce<Step[]>((steps, phase) => [...steps, ...phase(lastState(steps, state))], []);

export const runningTotals = (state: BattleState): number[] => boardTotals(state, state.level.grain);

export const equationTotal = (state: BattleState): number | null => boardTotal(state, state.level.grain);

/** The number an aim of this kind at this enemy has to make. */
export const targetOf = (enemy: Enemy, kind: AimKind): number =>
  kind === "strike" ? enemy.weakness : enemy.intent.damage;

export const aimTarget = (state: BattleState): number | null => {
  const enemy = aimedEnemy(state);
  return enemy && state.aim ? targetOf(enemy, state.aim.kind) : null;
};

/** The attacks that land when this turn ends. */
export const attacksLanding = (state: BattleState): number[] =>
  living(state)
    .filter((enemy) => enemy.intent.turns === 1 && enemy.intent.remaining > 0)
    .map((enemy) => enemy.intent.damage);

export const withRng = <T>(state: BattleState, use: (rng: Rng) => T): [T, number] => {
  const rng = createRng(state.seed);
  const result = use(rng);
  return [result, Math.floor(rng.next() * 4294967296)];
};

export const reject = (state: BattleState, reason: Extract<BattleEvent, { type: "rejected" }>["reason"]): Step[] => [
  { state, event: { type: "rejected", reason } },
];

export const quiet = (state: BattleState): Step[] => [{ state, event: null }];

/** A change to the sum being built: nothing happened, it was refused, or the board moved on. */
export const onBoard = (state: BattleState, next: Board | "needOperator" | "badStep" | null): Step[] => {
  if (next === null) return [];
  return typeof next === "string" ? reject(state, next) : quiet({ ...state, ...next });
};

export const clear = (state: BattleState): Step[] => onBoard(state, clearBoard(state));
