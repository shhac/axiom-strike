import {
  appears,
  base,
  checkScreen,
  expectThat,
  idle,
  onScreen,
  openFromTitle,
  readSave,
  readState,
  runLegs,
  tap,
} from "./harness.mjs";
import { endTurn, playTurns } from "./player.mjs";

const winFirstLevel = async ({ page, problems, shot, shotOnce }) => {
  await openFromTitle(page, `${base}?seed=7`, "add_1", problems, shot);
  await idle(page);
  const first = await playTurns(page, shotOnce);
  expectThat(problems, first.plan?.done === "won", `first level ended ${first.plan?.done}`);
  await page.waitForTimeout(900);
  expectThat(problems, (await readSave(page)).stories === 1, "a win did not light the campfire");
  expectThat(
    problems,
    await appears(page, "[data-result=won] [data-prizes]"),
    "the victory panel does not show the story prize",
  );
};

const readAtCampfire = async ({ page, problems, shot }) => {
  await tap(page, "[data-action=campfire]");
  await onScreen(page, "campfire");
  await checkScreen(page, problems, shot, { name: "fire_read", where: "campfire passage", settleMs: 400 });
  expectThat(problems, await appears(page, "[data-phase=read] [data-prizes]"), "the story does not show its prize");
  await tap(page, "[data-action=read-done]");
  await checkScreen(page, problems, shot, { name: "fire_ask", where: "campfire question", settleMs: 300 });
  await tap(page, "[data-action=read-again]");
  await tap(page, "[data-action=read-done]");
  await tap(page, "[data-answer=correct]");
  await page.waitForSelector("[data-reward='1-1']", { timeout: 3000 }).catch(() => problems.push("no reward shown"));
  await checkScreen(page, problems, shot, { name: "fire_done", where: "campfire reward", settleMs: 500 });
  const rewarded = await readSave(page);
  expectThat(
    problems,
    rewarded.potions === 1 && rewarded.scrolls === 1 && rewarded.stories === 0 && rewarded.read.length === 1,
    `campfire save wrong: ${JSON.stringify(rewarded)}`,
  );
};

const watchTheMapHero = async ({ page, problems, shot }) => {
  await tap(page, "[data-action=map]");
  await onScreen(page, "map");
  // Left alone, the map points at the levels that can be played; a touch clears it.
  expectThat(problems, (await page.locator("[data-nudge]").count()) === 0, "the map nudged straight away");
  // The first level was just beaten, so the hero walks on to the one it opened and stays there.
  expectThat(
    problems,
    await appears(page, "[data-map-hero=add_2]", 4000),
    "the map hero did not walk to the new level",
  );
  await shot("map_hero");
  const arrived = await page
    .waitForFunction(() => window.__axiom.save().heroAt === "add_2", null, { timeout: 3000 })
    .then(() => true)
    .catch(() => false);
  expectThat(problems, arrived, "the map hero's new spot was not saved");
  expectThat(problems, await appears(page, "[data-nudge]", 17000), "the idle map never pointed at a level");
  await shot("map_nudge");
  await page.locator("[data-screen=map]").click({ position: { x: 400, y: 20 }, force: true });
  expectThat(problems, (await page.locator("[data-nudge]").count()) === 0, "a touch did not clear the map nudge");
};

const useCarriedItems = async ({ page, problems, shot, shotOnce }) => {
  await tap(page, "[data-level=add_2]");
  await idle(page);
  const opening = await readState(page);
  expectThat(problems, opening.hints === 4 && opening.potions === 1, "items were not carried into the battle");

  // Take a hit on purpose so there is something to heal.
  const takeHit = async (turnsLeft) => {
    if ((await readState(page)).heroHp < 100 || turnsLeft === 0) return;
    await endTurn(page, shotOnce);
    return takeHit(turnsLeft - 1);
  };
  await takeHit(6);
  const before = await readState(page);
  await checkScreen(page, problems, shot, { name: "potion_ready", where: "battle with items", settleMs: 400 });
  await tap(page, "[data-action=potion]");
  await page.waitForTimeout(250);
  await shot("potion_used");
  await idle(page);
  const after = await readState(page);
  expectThat(problems, after.heroHp > before.heroHp && after.potions === 0, "the potion did not heal");
  expectThat(problems, (await readSave(page)).potions === 0, "the potion stayed in the bag");

  await tap(page, "[data-action=hint]");
  await tap(page, "[data-action=hint]");
  await tap(page, "[data-action=hint]");
  expectThat(problems, (await readSave(page)).scrolls === 1, "free hints used up a carried scroll");
  await tap(page, "[data-action=hint]");
  expectThat(problems, (await readSave(page)).scrolls === 0, "the carried scroll was not used up");
};

const changeSettingsAndLeave = async ({ page, problems, shot }) => {
  await tap(page, "[data-action=pause]");
  await page.waitForSelector("[data-screen=settings]");
  await checkScreen(page, problems, shot, { name: "pause", settleMs: 400 });
  await tap(page, "[data-setting=music]");
  await tap(page, "[data-setting=difficulty-gentle]");
  const tuned = (await readSave(page)).settings;
  expectThat(problems, tuned.music === false && tuned.difficulty === "gentle", "settings were not saved");
  await tap(page, "[data-action=leave]");
  await onScreen(page, "map");
};

/** Leaving mid-battle must not strand the next one. */
const comeBackOnGentle = async ({ page, problems }) => {
  await tap(page, "[data-level=add_2]");
  await idle(page);
  const gentle = await readState(page);
  expectThat(problems, gentle.level.tileMax === 9, `gentle setting not applied (tile max ${gentle.level.tileMax})`);
  await tap(page, "[data-action=pause]");
  await tap(page, "[data-action=leave]");
  await onScreen(page, "map");
};

const reloadAndStartOver = async ({ page, problems, shot }) => {
  await page.reload();
  await page.waitForTimeout(1200);
  const reloaded = await readSave(page);
  expectThat(problems, reloaded.stars.add_1 >= 1 && reloaded.settings.music === false, "progress did not persist");
  await tap(page, "[data-action=settings]");
  await page.waitForTimeout(300);
  await tap(page, "[data-action=reset]");
  await checkScreen(page, problems, shot, { name: "reset_confirm", where: "reset confirm", settleMs: 200 });
  await tap(page, "[data-action=reset]");
  await onScreen(page, "title");
  const wiped = await readSave(page);
  expectThat(
    problems,
    Object.keys(wiped.stars).length === 0 && wiped.seen.length === 0 && wiped.settings.music === false,
    "starting over did not wipe progress and keep settings",
  );
};

/** Win a level, read at the campfire, carry the reward into the next battle, drink it, and leave. */
const JOURNEY = [
  winFirstLevel,
  readAtCampfire,
  watchTheMapHero,
  useCarriedItems,
  changeSettingsAndLeave,
  comeBackOnGentle,
  reloadAndStartOver,
];

export const journey = (page) => runLegs(page, "journey", JOURNEY);
