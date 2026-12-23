import { describe, expect, it } from "vitest";
import { answerLeft, reduce, type Action, type BattleEvent, type BattleState, type Enemy } from "../src/engine/battle";
import { caveLevel, caveRiddles } from "../src/engine/cave";
import { dealHand, dealSwap } from "../src/engine/deal";
import type { Op } from "../src/engine/equation";
import { LEVELS, REGIONS, TIERS, findLevel, tuneLevel } from "../src/engine/levels";
import { reasonKey } from "../src/engine/reasonable";
import { createRng } from "../src/engine/rng";
import { castResult } from "../src/engine/skill";
import { solve } from "../src/engine/solver";
import { applyActions, cast, op, openingState, rigState, tap } from "./bots";

const DIVISION: readonly Op[] = ["+", "×", "÷"];
const seen = (values: number[], target: number, ops = DIVISION) => solve(values, ops, target, { reasonable: true });
const possible = (values: number[], target: number, ops = DIVISION) => solve(values, ops, target);

const TUNED = LEVELS.flatMap((level) => TIERS.map((tier) => tuneLevel(level, tier)));

describe("sums a player could be expected to see", () => {
  it.each<[string, number[], number]>([
    ["dividing brackets", [9, 7, 2], 8],
    ["dividing brackets in a longer sum", [35, 5, 29, 5, 4], 3],
    ["multiplying brackets in a longer sum", [2, 4, 6, 37], 73],
    ["brackets times a number outside the tables", [9, 5, 19], 266],
    ["a big number on the way", [4, 30, 24], 5],
    ["four numbers with a times or divide", [1, 2, 34, 10, 35], 8],
    ["a divide outside the times tables", [57, 19], 3],
  ])("leaves out %s", (_, values, target) => {
    expect(possible(values, target)).not.toBeNull();
    expect(seen(values, target)).toBeNull();
  });

  it("keeps table facts, one more step after them, and four numbers added or taken away", () => {
    expect(seen([24, 4], 6)).not.toBeNull();
    expect(seen([20, 4, 2], 7)?.ops).toEqual(["÷", "+"]);
    expect(seen([4, 5, 4], 24)?.ops).toEqual(["×", "+"]);
    expect(seen([4, 6, 8], 3)?.ops).toEqual(["×", "÷"]);
    expect(seen([20, 3, 30, 7], 46, ["+", "-"])).not.toBeNull();
    expect(seen([47, 1], 47, ["×"])).not.toBeNull();
  });

  it("expects brackets to be multiplied, but never divided", () => {
    expect(seen([2, 4, 5], 30)?.ops).toEqual(["+", "×"]);
    expect(seen([9, 3, 4], 24, ["-", "×"])?.ops).toEqual(["-", "×"]);
    expect(seen([20, 10, 5], 6)).toBeNull();
  });

  it("keeps apart two ways to the same total when only one of them may go on", () => {
    // 2 + 2 and 2 × 2 both make 4, but only the second may be divided and only the first may be a four-number sum.
    expect(reasonKey(["+"])).not.toBe(reasonKey(["×"]));
    expect(reasonKey(["+"])).toBe(reasonKey(["-"]));
    // Likewise 4 - 2 and 4 ÷ 2: were they treated as one, 4 ÷ 2 ÷ 2 would never be found.
    const all: readonly Op[] = ["+", "-", "×", "÷"];
    expect(solve([4, 2, 2], all, 1, { reasonable: true, minTiles: 3 })).not.toBeNull();
  });

  it("will not finish a sum that already divides brackets", () => {
    const prefix = { tiles: [0, 1, 2], ops: ["+", "÷"] satisfies Op[] };
    expect(solve([9, 7, 2, 1], DIVISION, 9, { prefix })).not.toBeNull();
    expect(solve([9, 7, 2, 1], DIVISION, 9, { prefix, reasonable: true })).toBeNull();
  });
});

describe("dealing sums a player could see", () => {
  it("promises a two-number answer that is a table fact, for every weakness and attack", () => {
    const unseen = TUNED.flatMap((level) =>
      [...level.weakness, ...level.attack].flatMap((target, seed) => {
        const hands = [
          dealHand(createRng(seed + 1), level, target, [target]),
          dealSwap(createRng(seed + 1), level, target, 5),
        ];
        const options = { maxTiles: 2, reasonable: true, grain: level.grain };
        return hands.every((hand) => solve(hand, level.ops, target, options)) ? [] : [`${level.id} ${target}`];
      }),
    );
    expect(unseen).toEqual([]);
  });

  it("offers a longer sum a player could see on nearly every hand", () => {
    LEVELS.forEach((level) => {
      const hits = Array.from({ length: 200 }, (_, seed) => {
        const rng = createRng(seed + 1);
        const target = rng.pick(level.weakness);
        const options = { minTiles: 3, maxTiles: 3, reasonable: true, grain: level.grain };
        return solve(dealHand(rng, level, target, []), level.ops, target, options) !== null;
      }).filter(Boolean).length;
      expect(hits / 200, level.id).toBeGreaterThan(0.9);
    });
  });

  it("never asks a cave riddle that only a sum nobody would see can answer", () => {
    REGIONS.forEach((region) => {
      const level = caveLevel(region.id);
      const unseen = Array.from({ length: 12 }, (_, seed) => caveRiddles(level, seed + 1))
        .flat()
        .filter(({ answer }) => answer !== null)
        .filter(({ hand, target }) => !solve(hand, level.ops, target, { reasonable: true, grain: level.grain }));
      expect(unseen, region.id).toEqual([]);
    });
  });
});

describe("in battle", () => {
  const stage = (values: number[], weakness: number, enemy: Partial<Enemy> = {}) =>
    rigState(openingState(findLevel("div_1"), 7), values, { hp: 100, maxHp: 100, weakness, ...enemy });
  const event = (state: BattleState, action: Action): BattleEvent | null | undefined => reduce(state, action)[0]?.event;
  const half: Action[] = [tap(0), op("+"), tap(1), op("÷"), tap(2)];

  it("agrees a hand is unfair when only a tricky sum is left, and shows the sum", () => {
    const state = stage([35, 5, 29, 5, 4], 3);
    const steps = reduce(state, { type: "unfair" });
    expect(steps[0]?.event).toEqual({ type: "fairEnough", swapped: 5, sum: "(35÷5+5)÷4=3" });
    expect(steps[0]?.state.called).toBe(false);
    expect(answerLeft(steps[0]!.state)?.tiles).toHaveLength(2);
  });

  it("keeps Sharp eye for a number nothing makes, and Look again for one a player could see", () => {
    expect(event(stage([20, 20, 20], 3), { type: "unfair" })?.type).toBe("sharpEye");
    expect(event(stage([16, 4, 2], 6), { type: "unfair" })?.type).toBe("lookAgain");
  });

  it("does not show a sum made with tiles already thrown away", () => {
    const wasted = applyActions(stage([9, 7, 2, 19, 20], 8), [tap(0), op("+"), tap(2), cast]);
    expect(event(wasted, { type: "unfair" })?.type).toBe("sharpEye");
  });

  it("does not call multiplying brackets unfair, and still pays extra for them", () => {
    const state = stage([3, 2, 4], 20);
    expect(event(state, { type: "unfair" })?.type).toBe("lookAgain");
    const struck = applyActions(state, [tap(0), op("+"), tap(1), op("×"), tap(2)]);
    expect(event(struck, cast)).toMatchObject({ exact: true, brainy: true, power: 4 });
  });

  describe("after a wrong call", () => {
    const pass: Action = { type: "endTurn" };
    const call: Action = { type: "unfair" };
    const shown = (state: BattleState, action: Action) =>
      reduce(state, action).flatMap(({ event: e }) => (e?.type === "couldHave" ? [e.sum] : []));

    it("shows how the number could have been made, once the turn is over and before the monsters move", () => {
      const called = applyActions(stage([20, 4, 1], 6, { intent: { damage: 8, remaining: 8, turns: 1 } }), [call]);
      const events = reduce(called, pass).map((step) => step.event?.type);
      expect(shown(called, pass)).toEqual(["20÷4+1=6"]);
      expect(events.indexOf("couldHave")).toBeLessThan(events.indexOf("enemyAttack"));
      expect(applyActions(called, [pass]).missed).toBeNull();
    });

    it("shows it too when the turn runs out on wrong answers", () => {
      const called = applyActions(stage([20, 4, 1], 6), [call, tap(0), op("+"), tap(1)]);
      expect(shown(called, cast)).toEqual(["20÷4+1=6"]);
    });

    it("never counts tiles thrown away before the number appeared", () => {
      const start = stage([10, 2, 24, 4, 19, 19, 19], 6);
      const hit = applyActions(start, [tap(0), op("+"), tap(1), cast, tap(2), op("÷"), tap(3), cast]);
      const shifted = { ...hit, enemies: hit.enemies.map((e, i) => (i === 0 ? { ...e, weakness: 12 } : e)) };
      expect(event(shifted, call)?.type).toBe("sharpEye");
    });

    it("says nothing about a number the player went on to make, or a turn with no wrong call", () => {
      const start = stage([20, 4, 1, 9, 9], 6);
      const made = applyActions(start, [call, tap(0), op("÷"), tap(1), op("+"), tap(2), cast]);
      expect(shown(made, pass)).toEqual([]);
      expect(shown(start, pass)).toEqual([]);
    });
  });

  it("does not spend a hint on a tricky sum", () => {
    expect(event(stage([9, 7, 2], 8), { type: "hint" })).toEqual({ type: "rejected", reason: "noExact" });
  });

  it("counts a sum that needed brackets as one number longer", () => {
    const struck = event(applyActions(stage([9, 7, 2], 8), half), cast);
    expect(struck).toMatchObject({ type: "strike", exact: true, brainy: true, power: 4, damage: 55 });
    const plain = event(applyActions(stage([20, 4, 1], 6), [tap(0), op("÷"), tap(1), op("+"), tap(2)]), cast);
    expect(plain).toMatchObject({ brainy: false, power: 3, damage: 35 });
  });

  it("gives nothing for brackets that only wrap padding, or on a miss", () => {
    const padded = applyActions(stage([3, 4, 1], 7), [tap(0), op("+"), tap(1), op("×"), tap(2)]);
    expect(event(padded, cast)).toMatchObject({ exact: true, brainy: false, power: 2, damage: 20 });
    expect(event(applyActions(stage([9, 7, 2], 5), half), cast)).toMatchObject({ exact: false, brainy: false });
  });

  it("sees through padding in the middle of a sum, but not real brackets around it", () => {
    const start = [tap(0), op("+"), tap(1), op("×"), tap(2)];
    const plain = applyActions(stage([3, 4, 1, 5], 12), [...start, op("+"), tap(3)]);
    expect(event(plain, cast)).toMatchObject({ exact: true, brainy: false, power: 3, damage: 35 });
    const brainy = applyActions(stage([3, 4, 1, 2], 14), [...start, op("×"), tap(3)]);
    expect(event(brainy, cast)).toMatchObject({ exact: true, brainy: true, power: 4, damage: 55 });
  });

  it("knocks a helmet off with a bracket sum, and hits for the bonus as well", () => {
    const helmeted = applyActions(stage([9, 7, 2], 8, { quirk: "helmet" }), half);
    expect(event(helmeted, cast)).toMatchObject({ helmet: "off", brainy: true, damage: 55 });
  });

  it("caps at the hardest hit, for a sum of more numbers than there are names for", () => {
    const four = [tap(0), op("+"), tap(1), op("+"), tap(2), op("+"), tap(3)];
    const huge = applyActions(stage([1, 2, 3, 4, 2, 9, 9], 20), [...four, op("×"), tap(4)]);
    expect(event(huge, cast)).toMatchObject({ exact: true, power: 6, damage: 80 });
  });

  it("counters harder when a block needed brackets", () => {
    const state = stage([9, 7, 2, 1], 3, { intent: { damage: 8, remaining: 8, turns: 1 } });
    const aim: Action = { type: "aim", aim: { enemyId: state.enemies[0]!.id, kind: "parry" } };
    expect(event(applyActions(state, [aim, ...half]), cast)).toMatchObject({ exact: true, brainy: true, counter: 20 });
  });

  it("rates a tricky sum that was found, and never holds a missed one against the player", () => {
    const state = stage([9, 7, 2, 20], 8);
    expect(castResult(applyActions(state, half))).toMatchObject({ exact: true });
    expect(castResult(applyActions(state, [tap(0), op("+"), tap(2)]))).toBeNull();
  });
});
