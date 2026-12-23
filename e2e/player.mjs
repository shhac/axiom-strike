import { appears, idle, layoutProblems, readState, screenshots, shotDir, tap } from "./harness.mjs";

const MAX_TURNS = 200;

const startPerfSampling = (page) =>
  page.evaluate(() => {
    const stamps = [performance.now()];
    const tick = (now) => {
      stamps.push(now);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    const longTasks = [];
    new PerformanceObserver((list) => list.getEntries().forEach((e) => longTasks.push(Math.round(e.duration)))).observe(
      { entryTypes: ["longtask"] },
    );
    window.__perf = { stamps, longTasks };
  });

const readPerf = (page) =>
  page.evaluate(() => {
    const { stamps, longTasks } = window.__perf;
    const f = stamps
      .slice(1)
      .map((stamp, i) => stamp - stamps[i])
      .sort((a, b) => a - b);
    return {
      frames: f.length,
      p50: f[Math.floor(f.length * 0.5)],
      p95: f[Math.floor(f.length * 0.95)],
      p99: f[Math.floor(f.length * 0.99)],
      max: f[f.length - 1],
      longTasks,
    };
  });

/** Runs in the page: parry what lands this turn, else strike the first enemy with an exact answer. */
const planMove = (page) =>
  page.evaluate(() => {
    const { state, solve, strikeDamage } = window.__axiom;
    const s = state();
    if (s.phase !== "player") return { done: s.phase, stars: s.stars, hp: s.heroHp };
    const alive = s.enemies.filter((e) => e.hp > 0);
    const values = s.hand.map((t) => t.value);
    const used = s.hand.flatMap((t, i) => (t.used ? [i] : []));
    // A monster that hates plus has to be struck without it; blocks are never restricted.
    const signs = (enemy, kind) =>
      kind === "strike" && enemy.quirk === "noPlus" ? s.level.ops.filter((op) => op !== "+") : s.level.ops;
    const tryFor = (enemy, kind, target, max) =>
      solve(values, signs(enemy, kind), target, { maxTiles: max, exclude: used, grain: s.level.grain });
    // A helmet soaks up a two-number sum (CLANG, no damage); three numbers knock it off and hurt.
    const clangs = (kind, enemy, answer) => kind === "strike" && enemy.quirk === "helmet" && answer.tiles.length < 3;
    const planFor = (kind, enemy, answer) => ({
      aim: `${kind}-${enemy.id}`,
      kind,
      enemy: enemy.id,
      clangs: clangs(kind, enemy, answer),
      lethal: kind === "strike" && !clangs(kind, enemy, answer) && strikeDamage[answer.tiles.length] >= enemy.hp,
      tiles: answer.tiles.map((i) => s.hand[i].id),
      ops: answer.ops,
      multi: s.level.ops.length > 1,
      wave: s.wave,
      n: alive.length,
    });
    const landing = alive.find((e) => e.intent.turns === 1 && e.intent.remaining > 0);
    const parry = landing && tryFor(landing, "parry", landing.intent.damage, 2);
    if (parry) return planFor("parry", landing, parry);
    for (const e of alive) {
      const a = tryFor(e, "strike", e.weakness, 3);
      if (a) return planFor("strike", e, a);
    }
    return { end: true, canCall: !s.called };
  });

/** Calls "Unfair!" and reports whether the game agreed: "right", "wrong", or "silent" if it said nothing. */
const callUnfair = async (page, shotOnce) => {
  const before = (await readState(page)).hand.map((tile) => tile.id);
  await tap(page, "[data-action=unfair]");
  const answered = await appears(page, "#fx .float-good, .toast");
  await shotOnce("call");
  await idle(page);
  if (!answered) return "silent";
  // A right call trades the leftover tiles for new ones; a wrong one leaves the hand as it was.
  const { hand } = await readState(page);
  return hand.some((tile) => !before.includes(tile.id)) ? "right" : "wrong";
};

/** Pass only appears once an Unfair call has been wrong this turn, and takes a moment to arm. */
const END_TURN_ARMS_MS = 800;

export const endTurn = async (page, shotOnce) => {
  // A right call deals new numbers and leaves Unfair in place, so it can take more than one.
  for (const _ of [1, 2, 3, 4]) {
    if ((await page.locator("[data-action=pass]").count()) > 0) break;
    await tap(page, "[data-action=unfair]");
    await idle(page);
  }
  await page.waitForTimeout(END_TURN_ARMS_MS);
  await tap(page, "[data-action=pass]");
  await page.waitForTimeout(250);
  await shotOnce("attack");
  await idle(page);
};

/** Returns true if the cast put a damage number on screen (expected for every exact strike). */
const castMove = async (page, plan, shotOnce) => {
  await tap(page, `[data-aim="${plan.aim}"]`);
  for (const [t, tileId] of plan.tiles.entries()) {
    if (t > 0 && plan.multi) await tap(page, `[data-op="${plan.ops[t - 1]}"]`);
    await tap(page, `[data-tile="${tileId}"]`);
  }
  const key = `w${plan.wave}n${plan.n}${plan.kind}t${plan.tiles.length}`;
  await shotOnce(`eq_${key}`);
  await tap(page, "[data-action=cast]");
  const showedDamage = await appears(page, plan.clangs ? "#fx .float-ko" : "#fx .float-damage");
  await shotOnce(`fx_${key}`);
  // Watched for together: the stars are gone in a moment, and could fade while the word was being found.
  const celebrations = plan.lethal ? ["#fx .float-ko", "#fx .burst-star"] : [];
  const celebrated = (await Promise.all(celebrations.map((part) => appears(page, part)))).every(Boolean);
  if (plan.lethal) await shotOnce("ko");
  await idle(page);
  // A monster that took a hit and survived has to look it.
  const survivedAHit = plan.kind === "strike" && !plan.lethal && !plan.clangs;
  const looksHurt = !survivedAHit || (await page.locator(`[data-enemy="${plan.enemy}"].is-hurt`).count()) > 0;
  if (survivedAHit) await shotOnce("hurt");
  return { showedDamage, celebrated, looksHurt };
};

const NEW_TALLY = {
  turns: 0,
  casts: 0,
  silentCasts: [],
  flatDefeats: 0,
  unmarkedHits: 0,
  calls: { right: 0, wrong: 0, silent: 0 },
};

/** Plays until the battle ends. Counts casts and keeps any that showed no damage number. */
export const playTurns = async (page, shotOnce, tally = NEW_TALLY) => {
  if (tally.turns >= MAX_TURNS) return { ...tally, timeout: true };
  const plan = await planMove(page);
  if (plan.done) return { ...tally, plan };
  // Out of answers: say so first, as a player would, and only then give the turn away.
  if (plan.end && plan.canCall) {
    const verdict = await callUnfair(page, shotOnce);
    const calls = { ...tally.calls, [verdict]: tally.calls[verdict] + 1 };
    return playTurns(page, shotOnce, { ...tally, turns: tally.turns + 1, calls });
  }
  if (plan.end) {
    await endTurn(page, shotOnce);
    return playTurns(page, shotOnce, { ...tally, turns: tally.turns + 1 });
  }
  const { showedDamage, celebrated, looksHurt } = await castMove(page, plan, shotOnce);
  return playTurns(page, shotOnce, {
    ...tally,
    turns: tally.turns + 1,
    casts: tally.casts + 1,
    silentCasts: showedDamage ? tally.silentCasts : [...tally.silentCasts, plan],
    flatDefeats: tally.flatDefeats + (celebrated ? 0 : 1),
    unmarkedHits: tally.unmarkedHits + (looksHurt ? 0 : 1),
  });
};

/**
 * What was wrong with a level once played. Taking full-resolution screenshots stalls the page, so
 * frame times only count (`timed`) on runs without them.
 */
const levelProblems = (outcome, perf, timed) =>
  [
    [outcome.timeout, "did not finish"],
    [outcome.plan?.done !== "won", `ended ${outcome.plan?.done ?? "unfinished"}`],
    [!(outcome.casts > 0), "no casts were made"],
    [
      outcome.silentCasts.length > 0,
      `${outcome.silentCasts.length} casts showed no damage number: ${JSON.stringify(outcome.silentCasts)}`,
    ],
    [outcome.flatDefeats > 0, `${outcome.flatDefeats} defeats had no KO burst`],
    [outcome.unmarkedHits > 0, `${outcome.unmarkedHits} monsters survived a hit without looking hurt`],
    [outcome.calls.silent > 0, `${outcome.calls.silent} Unfair calls got no answer`],
    [!(perf.frames > 100), `only ${perf.frames} frames sampled`],
    [timed && !(perf.p95 < 20), `p95 frame ${perf.p95}ms`],
    [timed && perf.longTasks.some((ms) => ms > 100), `long tasks ${perf.longTasks}`],
  ].flatMap(([wrong, problem]) => (wrong ? [problem] : []));

/** A whole level, measured: frame times and stalls while playing, layout once the hand is dealt. */
export const playLevel = async (page, prefix, open, { timed = true } = {}) => {
  const problems = [];
  const { shot, shotOnce } = screenshots(page, prefix);
  await open(problems, shot);
  if (!(await appears(page, "[data-say=enemy]", 5000))) problems.push("no monster spoke as the wave arrived");
  await shot("taunt");
  await idle(page);
  // Tiles scale in as they are dealt, so sizes are only meaningful once that has finished.
  await page.waitForTimeout(700);
  problems.push(...(await layoutProblems(page, "battle")));
  // Sampling starts once the first hand is on screen: this measures play, not page load.
  await startPerfSampling(page);
  const outcome = await playTurns(page, shotOnce);
  await page.waitForTimeout(900);
  await shot("z_result");
  problems.push(...(await layoutProblems(page, "result")));
  const perf = await readPerf(page);

  problems.push(...levelProblems(outcome, perf, timed && !shotDir));
  return { outcome, perf, problems };
};
