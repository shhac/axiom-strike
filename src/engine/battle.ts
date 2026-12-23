import { forgiven, hint, unfair } from "./answers";
import {
  bannedNow,
  boardRules,
  chain,
  clear,
  fighters,
  HERO_MAX_HP,
  isLucky,
  lastState,
  living,
  onBoard,
  POTION_HEAL,
  quiet,
  reject,
  runningTotals,
  targetOf,
  withRng,
  type Action,
  type Aim,
  type BattleState,
  type Enemy,
  type Intent,
  type Step,
} from "./battleState";
import { EMPTY_EQUATION, pickOp, placeTile, sumPower, undoLast, usesBrackets } from "./board";
import type { LandId, Level, Quirk } from "./levels";
import { dealStep, defaultAim, openWave, rerollIntent, rollWeakness } from "./waves";

export {
  aimTarget,
  attacksLanding,
  bannedNow,
  bannedOp,
  equationTotal,
  HERO_MAX_HP,
  isLucky,
  lastState,
  targetOf,
  type Action,
  type AimKind,
  type BattleEvent,
  type BattleState,
  type Enemy,
  type Kit,
  type Step,
} from "./battleState";
export { createBattle } from "./waves";
export { answerLeft, hintNext } from "./answers";

export const STRIKE_DAMAGE = [0, 0, 20, 35, 55, 80] as const;
const COUNTER_PER_POWER = 5;
/** One away still scratches; anything further misses, so guessing gets nowhere. */
const NEAR_MISS_DAMAGE = 1;

const MAX_RAGE = 3;
const HELMET_DENTS = 2;
/** A helmet comes straight off for a sum of this many numbers or more. */
const HELMET_BREAKER = 3;

/** The quirk each land's boss takes on at half health. */
const PHASE_QUIRK: Record<LandId, Quirk> = {
  add: "helmet",
  sub: "noPlus",
  mul: "noPlus",
  div: "helmet",
  big: "helmet",
  frac: "helmet",
};

const without = (state: BattleState, enemyId: number): BattleState => ({
  ...state,
  enemies: state.enemies.filter((enemy) => enemy.id !== enemyId),
});

/** Any lucky monster still about when the wave is won runs for it. */
const scatter = (state: BattleState): Step[] =>
  living(state)
    .filter(isLucky)
    .reduce<Step[]>((steps, { id }) => {
      const gone = without(lastState(steps, state), id);
      return [...steps, { state: gone, event: { type: "fled", enemyId: id } }];
    }, []);

const updateEnemy = (state: BattleState, enemyId: number, change: (enemy: Enemy) => Enemy): BattleState => ({
  ...state,
  enemies: state.enemies.map((enemy) => (enemy.id === enemyId ? change(enemy) : enemy)),
});

const starsFor = (heroHp: number) => {
  if (heroHp >= HERO_MAX_HP * 0.7) return 3;
  if (heroHp >= HERO_MAX_HP * 0.35) return 2;
  return 1;
};

/** After damage: mark defeats, then move to the next wave or victory if the field is clear. */
const settle = (state: BattleState, enemyId: number): Step[] => {
  const enemy = state.enemies.find((candidate) => candidate.id === enemyId);
  if (!enemy || enemy.hp > 0) return [];
  const defeated: Step = { state: { ...state, aim: defaultAim(state) }, event: { type: "defeated", enemyId } };
  const prize: Step[] = isLucky(enemy) ? [{ state: defeated.state, event: { type: "caught", enemyId } }] : [];
  if (fighters(state).length > 0) return [defeated, ...prize];

  const fled = scatter(defeated.state);
  const cleared = lastState(fled, defeated.state);
  const before = [defeated, ...prize, ...fled];
  const nextWave = state.wave + 1;
  if (nextWave >= state.level.waves.length) {
    const stars = starsFor(state.heroHp);
    return [...before, { state: { ...cleared, phase: "won", stars }, event: { type: "won", stars } }];
  }
  return [...before, ...openWave({ ...cleared, turn: 0 }, nextWave)];
};

/** One step off the number: one away, or a half or a quarter away where the land counts in those. */
export const isNearMiss = (distance: number, level: Level) => distance === level.grain;

const strikeDamage = (distance: number, power: number, level: Level): number => {
  if (distance === 0) return STRIKE_DAMAGE[Math.min(power, 5)] ?? 0;
  return isNearMiss(distance, level) ? NEAR_MISS_DAMAGE : 0;
};

type HelmetHit = { stopped: boolean; change?: Partial<Pick<Enemy, "quirk" | "dents">>; shown?: "dent" | "off" };

/**
 * What a hit does to a helmet, and whether the helmet stops its damage. Two numbers only dent it,
 * and the second dent knocks it off, so short sums still get through, just more slowly. Three or
 * more smash it off at once, and only they hurt.
 */
const helmetHit = ({ quirk, dents }: Enemy, exact: boolean, power: number): HelmetHit => {
  if (quirk !== "helmet") return { stopped: false };
  if (!exact) return { stopped: true };
  if (power >= HELMET_BREAKER) return { stopped: false, change: { quirk: null }, shown: "off" };
  if (dents + 1 >= HELMET_DENTS) return { stopped: true, change: { quirk: null }, shown: "off" };
  return { stopped: true, change: { dents: dents + 1 }, shown: "dent" };
};

/** After an exact hit it survived, a monster moves its weakness to a number that suits whatever quirk it has left. */
const shiftWeakness = (state: BattleState, enemyId: number): Step[] => {
  const enemy = state.enemies.find((candidate) => candidate.id === enemyId);
  if (!enemy) return [];
  const [weakness, seed] = withRng(state, (rng) =>
    rollWeakness(rng, state.level, { avoid: enemy.weakness, quirk: enemy.quirk }),
  );
  const shifted = updateEnemy({ ...state, seed }, enemyId, (e) => ({ ...e, weakness }));
  return [{ state: shifted, event: { type: "weaknessShift", enemyId } }];
};

/** A boss that has just dropped to half health takes on its land's quirk, with a weakness that suits it. */
const bossPhase = (state: BattleState, enemyId: number): Step[] => {
  const enemy = state.enemies.find((candidate) => candidate.id === enemyId);
  const halfway = enemy && enemy.hp > 0 && enemy.hp <= enemy.maxHp / 2;
  if (!enemy || enemy.kind !== "boss" || enemy.phased || !halfway) return [];
  const quirk = PHASE_QUIRK[state.level.region];
  const [weakness, seed] = withRng(state, (rng) => rollWeakness(rng, state.level, { avoid: enemy.weakness, quirk }));
  const next = updateEnemy({ ...state, seed }, enemyId, (e) => ({ ...e, quirk, dents: 0, phased: true, weakness }));
  return [{ state: next, event: { type: "bossPhase", enemyId, quirk } }];
};

/** The sum being cast: what it makes, how hard it hits, and whether it needed brackets. */
type Sum = { total: number; power: number; brackets: boolean };

const strike = (state: BattleState, enemy: Enemy, { total, power, brackets }: Sum): Step[] => {
  const distance = Math.abs(total - enemy.weakness);
  const exact = distance === 0;
  const helmet = helmetHit(enemy, exact, power);
  const damage = helmet.stopped ? 0 : strikeDamage(distance, power, state.level);
  const hit = updateEnemy(state, enemy.id, (e) => ({ ...e, hp: Math.max(0, e.hp - damage), ...helmet.change }));
  const dealt = helmet.shown ? { helmet: helmet.shown } : {};
  const brainy = exact && brackets;
  const struck: Step = {
    state: hit,
    event: { type: "strike", enemyId: enemy.id, damage, exact, power, brainy, ...dealt },
  };

  const survived = enemy.hp - damage > 0;
  if (!exact || !survived) return [struck, ...settle(hit, enemy.id)];

  const phase = bossPhase(hit, enemy.id);
  return [struck, ...(phase.length > 0 ? phase : shiftWeakness(hit, enemy.id))];
};

const exactParry = (state: BattleState, enemy: Enemy, { power, brackets }: Sum): Step[] => {
  const counter = COUNTER_PER_POWER * power;
  const [intent, seed] = rerollIntent(state, enemy.id, 0);
  const next = updateEnemy({ ...state, seed }, enemy.id, (e) => ({
    ...e,
    hp: Math.max(0, e.hp - counter),
    intent,
    rage: 0,
  }));
  return [
    {
      state: next,
      event: {
        type: "parry",
        enemyId: enemy.id,
        exact: true,
        brainy: brackets,
        blocked: enemy.intent.remaining,
        counter,
      },
    },
    ...settle(next, enemy.id),
    ...bossPhase(next, enemy.id),
  ];
};

/** A near miss softens the blow but never by more than half: only an exact answer stops it. */
const softenedBlow = ({ damage, remaining }: Intent, total: number): number => {
  const floor = Math.ceil(damage / 2);
  // Rounded up, so an answer with a half in it never leaves half a point of health.
  return Math.min(remaining, Math.max(floor, Math.min(damage, Math.ceil(Math.abs(total - damage)))));
};

const nearParry = (state: BattleState, enemy: Enemy, total: number): Step[] => {
  const softened = softenedBlow(enemy.intent, total);
  const blocked = enemy.intent.remaining - softened;
  const next = updateEnemy(state, enemy.id, (e) => ({ ...e, intent: { ...e.intent, remaining: softened } }));
  return [
    { state: next, event: { type: "parry", enemyId: enemy.id, exact: false, brainy: false, blocked, counter: 0 } },
  ];
};

const parry = (state: BattleState, enemy: Enemy, sum: Sum): Step[] =>
  sum.total === enemy.intent.damage ? exactParry(state, enemy, sum) : nearParry(state, enemy, sum.total);

/** A lucky monster never attacks: its turn only brings it closer to running away. */
const luckyTurn = (state: BattleState, enemyId: number, flees: number): Step[] => {
  if (flees > 0) return quiet(updateEnemy(state, enemyId, (e) => ({ ...e, flees })));
  const gone = without(state, enemyId);
  return [{ state: { ...gone, aim: defaultAim(gone) }, event: { type: "fled", enemyId } }];
};

const enemyTurn = (state: BattleState, enemyId: number): Step[] => {
  if (state.phase !== "player") return [];
  const enemy = state.enemies.find((candidate) => candidate.id === enemyId);
  if (!enemy) return [];
  if (enemy.flees !== null) return luckyTurn(state, enemyId, enemy.flees - 1);
  const turns = enemy.intent.turns - 1;
  if (turns > 0) return quiet(updateEnemy(state, enemyId, (e) => ({ ...e, intent: { ...e.intent, turns } })));

  const damage = enemy.intent.remaining;
  const heroHp = Math.max(0, state.heroHp - damage);
  const ignored = damage === enemy.intent.damage;
  const rage = ignored ? Math.min(MAX_RAGE, enemy.rage + 1) : enemy.rage;
  const [intent, seed] = rerollIntent(state, enemyId, rage);
  const after = updateEnemy({ ...state, seed, heroHp }, enemyId, (e) => ({ ...e, intent, rage }));
  const attack: Step = { state: after, event: { type: "enemyAttack", enemyId, damage } };
  if (heroHp > 0) return [attack];
  return [attack, { state: { ...after, phase: "lost" }, event: { type: "lost" } }];
};

/** Shows the sum behind a wrong call, now that it is too late to be a free answer. */
const ownUp = (state: BattleState): Step[] =>
  state.missed === null ? [] : [{ state: { ...state, missed: null }, event: { type: "couldHave", sum: state.missed } }];

/** Every enemy alive when the phase starts takes its turn in order, then a new hand is dealt. */
const enemyPhase = (state: BattleState): Step[] =>
  chain(
    state,
    ownUp,
    ...living(state).map(
      ({ id }) =>
        (current: BattleState) =>
          enemyTurn(current, id),
    ),
    (end) => (end.phase === "player" ? [dealStep(end)] : []),
  );

const endTurn = (state: BattleState): Step[] => chain(state, clear, enemyPhase);

const cast = (state: BattleState): Step[] => {
  const totals = runningTotals(state);
  const total = totals.at(-1);
  if (total === undefined || state.equation.tiles.length < 2) return reject(state, "tooShort");
  const enemy = living(state).find((candidate) => candidate.id === state.aim?.enemyId);
  if (!enemy || !state.aim) return reject(state, "noAim");
  const banned = bannedNow(state);
  if (banned && state.equation.ops.includes(banned)) return reject(state, "bannedSign");

  const wasted = total !== targetOf(enemy, state.aim.kind);
  const hand = wasted
    ? state.hand.map((tile) => (state.equation.tiles.includes(tile.id) ? { ...tile, wasted } : tile))
    : forgiven(state.hand);
  const missed = wasted ? state.missed : null;
  const spent: BattleState = { ...state, hand, equation: EMPTY_EQUATION, hintPath: null, missed };
  const { ops } = state.equation;
  const sum: Sum = { total, power: sumPower(totals, ops), brackets: usesBrackets(totals, ops) };
  const steps = state.aim.kind === "strike" ? strike(spent, enemy, sum) : parry(spent, enemy, sum);

  const end = lastState(steps, spent);
  const tilesLeft = end.hand.filter((tile) => !tile.used).length;
  const waveChanged = end.wave !== state.wave;
  if (end.phase !== "player" || waveChanged || tilesLeft >= 2) return steps;
  return [...steps, ...enemyPhase(end)];
};

const potion = (state: BattleState): Step[] => {
  if (state.potions <= 0) return reject(state, "noPotions");
  if (state.heroHp >= HERO_MAX_HP) return reject(state, "fullHealth");
  const heroHp = Math.min(HERO_MAX_HP, state.heroHp + POTION_HEAL);
  return [
    {
      state: { ...state, heroHp, potions: state.potions - 1 },
      event: { type: "healed", amount: heroHp - state.heroHp },
    },
  ];
};

/** Anything alive can be struck; a lucky monster has no attack to block. */
const aimable = (state: BattleState, aim: Aim): boolean => {
  const enemy = living(state).find((candidate) => candidate.id === aim.enemyId);
  return enemy !== undefined && !(aim.kind === "parry" && isLucky(enemy));
};

export const reduce = (state: BattleState, action: Action): Step[] => {
  if (state.phase !== "player") return [];
  switch (action.type) {
    case "tapTile":
      return onBoard(state, placeTile(state, action.tileId, boardRules(state)));
    case "tapOp":
      return action.op === bannedNow(state)
        ? reject(state, "bannedSign")
        : onBoard(state, pickOp(state, action.op, boardRules(state)));
    case "undo":
      return onBoard(state, undoLast(state));
    case "clear":
      return clear(state);
    case "aim":
      return aimable(state, action.aim) ? quiet({ ...state, aim: action.aim }) : [];
    case "cast":
      return cast(state);
    case "endTurn":
      return endTurn(state);
    case "hint":
      return hint(state);
    case "potion":
      return potion(state);
    case "unfair":
      return unfair(state);
  }
};
