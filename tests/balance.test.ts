import { describe, expect, it } from "vitest";
import { findLevel, TIERS, tuneLevel } from "../src/engine/levels";
import { callerBot, mashAndCallBot, masherBot, solverBot, winRate } from "./bots";
import { TUNED } from "./helpers";

const addLevel = findLevel("add_1");

describe("simulated players", () => {
  it("a child who only adds two numbers wins the first level", () => {
    const result = winRate(addLevel, solverBot(2), 300);
    console.log("two-tile bot, level 1:", JSON.stringify(result));
    expect(result.rate).toBeGreaterThanOrEqual(0.9);
  });

  it("a child who never parries still gets through the first level", () => {
    const result = winRate(addLevel, solverBot(2, { parries: false }), 300);
    console.log("two-tile bot that never parries, level 1:", JSON.stringify(result));
    expect(result.rate).toBeGreaterThanOrEqual(0.9);
  });

  it("longer equations finish faster than two-tile play", () => {
    const short = winRate(addLevel, solverBot(2), 300);
    const long = winRate(addLevel, solverBot(4), 300);
    console.log("four-tile bot, level 1:", JSON.stringify(long));
    expect(long.meanTurns).toBeLessThan(short.meanTurns);
  });

  it("random mashing mostly loses", () => {
    const result = winRate(addLevel, masherBot, 300);
    console.log("masher, level 1:", JSON.stringify(result));
    expect(result.rate).toBeLessThan(0.25);
  });

  it.each(TUNED)("$name is winnable with two-number answers", ({ level }) => {
    expect(winRate(level, solverBot(2), 60).rate).toBeGreaterThanOrEqual(0.9);
  });

  it.each(TUNED)("$name is not winnable by mashing", ({ level }) => {
    expect(winRate(level, masherBot, 60).rate).toBeLessThan(0.3);
  });

  it("calling Unfair when stuck finishes sooner, never later", () => {
    [addLevel, findLevel("div_5")].forEach((level) => {
      const plain = winRate(level, solverBot(2), 200);
      const calling = winRate(level, callerBot(solverBot(2)), 200);
      expect(calling.rate).toBeGreaterThanOrEqual(plain.rate);
      expect(calling.meanTurns).toBeLessThan(plain.meanTurns);
    });
  });

  // Looser than plain mashing: a blind call is right now and then and hands over an easy pair.
  it.each(TUNED)("$name is not winnable by mashing and calling Unfair blindly", ({ level }) => {
    expect(winRate(level, mashAndCallBot, 60).rate).toBeLessThan(0.45);
  });

  it("a gentler tier is kinder and a tougher tier harsher to a child who never parries", () => {
    const level = findLevel("add_3");
    const [gentle, standard, tough] = TIERS.map(
      (tier) => winRate(tuneLevel(level, tier), solverBot(2, { parries: false }), 200).meanHp,
    );
    expect(gentle).toBeGreaterThan(standard!);
    expect(standard).toBeGreaterThan(tough!);
  });
});
