import {
  attacksLanding,
  bannedOp,
  fighters,
  HERO_MAX_HP,
  HINTS_PER_LEVEL,
  living,
  NO_KIT,
  withRng,
  type Aim,
  type BattleState,
  type Enemy,
  type Intent,
  type Kit,
  type Step,
} from "./battleState";
import { EMPTY_EQUATION, freshTiles } from "./board";
import { canPair, dealHand } from "./deal";
import { ENEMY_HP, type Level, type Quirk } from "./levels";
import { createRng, type Rng } from "./rng";

/** The deal can only promise exact parries for this many attacks in one turn. */
const MAX_LANDING_TOGETHER = 2;
const RAGE_STEP = 2;

const LUCKY_ODDS = 6;
const LUCKY_STAYS = 3;
const LUCKY_ROOM = 2;

/** Enemies wind up again in two turns, or three if two others would already land that turn. */
const rollTurns = (others: readonly Enemy[]): number =>
  others.filter((enemy) => enemy.intent.turns === 2).length >= MAX_LANDING_TOGETHER ? 3 : 2;

const rollIntent = (rng: Rng, level: Level, others: readonly Enemy[], rage: number): Intent => {
  // Ignored attacks get bigger, but never beyond what two added tiles can still answer.
  const ceiling = level.tileMax * 2 - 1;
  const base = rng.pick(level.attack);
  const damage = level.rage ? Math.max(base, Math.min(ceiling, base + RAGE_STEP * rage)) : base;
  return { damage, remaining: damage, turns: rollTurns(others) };
};

export const rerollIntent = (state: BattleState, enemyId: number, rage: number): [Intent, number] => {
  const others = living(state).filter((other) => other.id !== enemyId);
  return withRng(state, (rng) => rollIntent(rng, state.level, others, rage));
};

/** A monster that hates a sign only ever gets a weakness two tiles can make without it. */
export const rollWeakness = (
  rng: Rng,
  level: Level,
  options: { avoid?: number; quirk?: Quirk | null } = {},
): number => {
  const fresh = level.weakness.filter((value) => value !== options.avoid);
  const banned = options.quirk === "noPlus" ? "+" : undefined;
  const makeable = banned ? fresh.filter((value) => canPair(level, value, banned)) : fresh;
  return rng.pick(makeable.length > 0 ? makeable : fresh);
};

export const defaultAim = (state: BattleState): Aim | null => {
  const aimed = living(state).find((enemy) => enemy.id === state.aim?.enemyId);
  if (aimed && state.aim) return state.aim;
  const first = fighters(state)[0] ?? living(state)[0];
  return first ? { enemyId: first.id, kind: "strike" } : null;
};

export const dealStep = (state: BattleState): Step => {
  const aim = defaultAim(state);
  const strikeEnemy = living(state).find((enemy) => enemy.id === aim?.enemyId) ?? living(state)[0];
  const landing = attacksLanding(state);
  const [values, seed] = withRng(state, (rng) =>
    dealHand(
      rng,
      state.level,
      strikeEnemy?.weakness ?? state.level.weakness[0] ?? 2,
      landing,
      bannedOp(strikeEnemy, "strike") ?? undefined,
    ),
  );
  const hand = freshTiles(values, state.nextId);
  return {
    state: {
      ...state,
      seed,
      hand,
      nextId: state.nextId + hand.length,
      equation: EMPTY_EQUATION,
      hintPath: null,
      called: false,
      missed: null,
      aim,
      turn: state.turn + 1,
    },
    event: { type: "deal" },
  };
};

/**
 * Now and then a golden monster joins a small wave. It never attacks and never holds the wave
 * up; beating it before it runs is a bonus. It is rolled from its own stream, so whether one
 * turns up changes nothing else about the battle.
 */
const luckyVisitor = (state: BattleState, id: number): Enemy | null => {
  const specs = state.level.waves[state.wave] ?? [];
  const first = specs[0];
  const roomy = specs.length <= LUCKY_ROOM && !specs.some((spec) => spec.kind === "boss");
  if (!first || !roomy || state.level.step === 0) return null;
  const rng = createRng((state.seed ^ 0x51ed270b ^ state.wave) >>> 0);
  if (rng.int(1, LUCKY_ODDS) !== 1) return null;
  return {
    id,
    kind: "minion",
    family: first.family,
    hp: ENEMY_HP.minion,
    maxHp: ENEMY_HP.minion,
    weakness: rollWeakness(rng, state.level),
    // It has no attack; this stands in so nothing that reads an intent has to special-case it.
    intent: { damage: 0, remaining: 0, turns: Infinity },
    rage: 0,
    quirk: null,
    dents: 0,
    phased: false,
    flees: LUCKY_STAYS,
  };
};

const waveStep = (state: BattleState, wave: number): Step => {
  const specs = state.level.waves[wave] ?? [];
  const [regulars, seed] = withRng(state, (rng) =>
    specs.map((spec, index): Enemy => {
      const damage = rng.pick(state.level.attack);
      return {
        id: state.nextId + index,
        kind: spec.kind,
        family: spec.family,
        hp: ENEMY_HP[spec.kind],
        maxHp: ENEMY_HP[spec.kind],
        weakness: rollWeakness(rng, state.level, { quirk: spec.quirk }),
        // Staggered so nothing lands on the first turn of a wave and at most two land together.
        intent: { damage, remaining: damage, turns: 2 + (index % 2) },
        rage: 0,
        quirk: spec.quirk ?? null,
        dents: 0,
        phased: false,
        flees: null,
      };
    }),
  );
  const lucky = luckyVisitor({ ...state, wave }, state.nextId + regulars.length);
  const enemies = lucky ? [...regulars, lucky] : regulars;
  return {
    state: { ...state, seed, wave, enemies, nextId: state.nextId + enemies.length, aim: null, hand: [] },
    event: { type: "waveStart", wave },
  };
};

export const openWave = (state: BattleState, wave: number): [Step, Step] => {
  const arrival = waveStep(state, wave);
  return [arrival, dealStep(arrival.state)];
};

/** Always two steps: the first wave arriving, then the first hand being dealt. */
export const createBattle = (level: Level, seed: number, kit: Kit = NO_KIT): readonly [Step, Step] => {
  const blank: BattleState = {
    level,
    seed,
    wave: 0,
    turn: 0,
    phase: "player",
    heroHp: HERO_MAX_HP,
    enemies: [],
    hand: [],
    equation: EMPTY_EQUATION,
    aim: null,
    hints: HINTS_PER_LEVEL + kit.scrolls,
    potions: kit.potions,
    hintPath: null,
    called: false,
    missed: null,
    nextId: 1,
    stars: 0,
  };
  return openWave(blank, 0);
};
