import { appears, base, checkScreen, expectThat, onScreen, readSave, runLegs, screenshots, tap } from "./harness.mjs";

/** A save with stars to spend: a land finished, its second chest ready, and some far-land progress. */
export const RICH_SAVE = {
  stars: { add_1: 3, add_2: 3, add_3: 3, add_4: 3, add_5: 3, sub_1: 3, sub_2: 3, mul_1: 3 },
  chests: { add: 1 },
  pet: "add",
  beaten: { add_minion: 12, add_boss: 1 },
  heroAt: "add_5",
  seen: ["add", "sub", "mul", "div", "big", "frac", "add_boss"],
};

/** The numbers on the tiles still free, with the element index of each, read off the screen. */
const freeTiles = (page) =>
  page.evaluate(() =>
    [...document.querySelectorAll("[data-tile]")].flatMap((tile, index) =>
      tile.disabled ? [] : [{ index, value: Number(tile.getAttribute("aria-label").replace("Number ", "")) }],
    ),
  );

/** Builds a two-tile sum for `target` on a sum panel in an addition land, and presses its big button. */
const makeOnPanel = async (page, target) => {
  const tiles = await freeTiles(page);
  const pair = tiles.flatMap((a) =>
    tiles.filter((b) => b.index > a.index && a.value + b.value === target).map((b) => [a, b]),
  )[0];
  if (!pair) return false;
  for (const { index } of pair) await page.locator("[data-tile]").nth(index).tap();
  await tap(page, "[data-action=cast]");
  return true;
};

const openAChest = async ({ page, problems, shot }) => {
  await page.goto(base);
  await checkScreen(page, problems, shot, { name: "title_streak", where: "title", settleMs: 1500 });
  await tap(page, "[data-action=play]");
  await onScreen(page, "map");
  await checkScreen(page, problems, shot, { name: "map_rich", where: "map with chests", settleMs: 600 });
  await tap(page, "[data-chest=mul]");
  expectThat(problems, await appears(page, "[data-hint]"), "a chest that is not ready gave no hint");
  await tap(page, "[data-cave=add]");
  await page.waitForTimeout(300);
  expectThat(problems, (await page.evaluate(() => window.__axiom.screen())) === "map", "a locked cave opened");
  await tap(page, "[data-chest=add]");
  await onScreen(page, "lock");
  await checkScreen(page, problems, shot, { name: "lock", where: "chest lock", settleMs: 600 });
  for (const dial of [0, 1, 2]) {
    await tap(page, `[data-dial="${dial}"]`);
    const target = Number(await page.locator(`[data-dial="${dial}"] .num`).getAttribute("aria-label"));
    // A pair meant for another dial may have been used; new numbers always bring one back.
    if (!(await makeOnPanel(page, target))) {
      await tap(page, "[data-action=redeal]");
      expectThat(problems, await makeOnPanel(page, target), `no pair for lock ${dial} even after new numbers`);
    }
    await page.waitForTimeout(250);
  }
  expectThat(
    problems,
    await appears(page, "[data-result=chest] [data-prize=key]", 3000),
    "the chest did not open on a key",
  );
  await checkScreen(page, problems, shot, { name: "lock_open", where: "opened chest", settleMs: 500 });
  const opened = await readSave(page);
  expectThat(
    problems,
    opened.chests.add === 2 && opened.potions === 1 && opened.scrolls === 1,
    `chest save wrong: ${JSON.stringify([opened.chests, opened.potions, opened.scrolls])}`,
  );
  await tap(page, "[data-action=map]");
  await onScreen(page, "map");
};

const clearACave = async ({ page, problems, shot }) => {
  await tap(page, "[data-cave=add]");
  await onScreen(page, "cave");
  await checkScreen(page, problems, shot, { name: "cave", where: "cave riddle", settleMs: 500 });
  for (const round of [0, 1, 2, 3, 4, 5, 6, 7]) {
    await page.waitForSelector(`[data-riddle="${round}"]`);
    const { values, target } = await page.evaluate(() => ({
      values: [...document.querySelectorAll(".cave-tiles .tile .num")].map((n) => Number(n.getAttribute("aria-label"))),
      target: Number(document.querySelector(".cave-target").getAttribute("aria-label")),
    }));
    const possible = await page.evaluate(
      ({ values, target }) => window.__axiom.solve(values, ["+"], target, { maxTiles: 5 }) !== null,
      { values, target },
    );
    await tap(page, `[data-answer=${possible ? "yes" : "no"}]`);
    expectThat(
      problems,
      await appears(page, "[data-verdict=right]"),
      `cave riddle ${round} marked a right answer wrong`,
    );
    if (round === 0) await shot("cave_verdict");
    await tap(page, "[data-action=next]");
  }
  expectThat(problems, await appears(page, "[data-result=cave]", 3000), "the cave never finished");
  await checkScreen(page, problems, shot, { name: "cave_done", where: "cave result", settleMs: 800 });
  const cleared = await readSave(page);
  expectThat(
    problems,
    cleared.stars.cave_add === 3 && cleared.potions === 2,
    `cave save wrong: ${JSON.stringify(cleared.stars)}`,
  );
  await tap(page, "[data-action=map]");
  await onScreen(page, "map");
};

const visitFarLands = async ({ page, problems, shot }) => {
  await tap(page, "[data-action=page]");
  await checkScreen(page, problems, shot, { name: "map_far", where: "far lands map", settleMs: 500 });
  expectThat(
    problems,
    (await page.locator("[data-land-lock=frac]").count()) === 1,
    "fractions was not locked at 24 stars",
  );
  expectThat(
    problems,
    (await page.locator("[data-land-lock=big]").count()) === 0,
    "big numbers was not open at 24 stars",
  );
  await tap(page, "[data-action=page]");
};

const meetThePet = async ({ page, problems, shot }) => {
  await tap(page, "[data-action=campfire]");
  await onScreen(page, "campfire");
  await checkScreen(page, problems, shot, { name: "camp", where: "camp", settleMs: 500 });
  await tap(page, "[data-action=pet]");
  expectThat(problems, await appears(page, ".camp-pet-says"), "the pet said nothing when tapped");
  expectThat(problems, await appears(page, "[data-pet=cheer]"), "the pet did not hop when tapped");
  await checkScreen(page, problems, shot, { name: "camp_pet", where: "camp with the pet tapped", settleMs: 200 });
};

const openTheBook = async ({ page, problems, shot }) => {
  await tap(page, "[data-camp=book]");
  await checkScreen(page, problems, shot, { name: "camp_book", where: "monster book", settleMs: 300 });
  expectThat(problems, (await page.locator(".book-page.is-gold").count()) === 1, "ten beaten did not gild a book page");
  await tap(page, "[data-action=camp]");
};

const changeGear = async ({ page, problems, shot }) => {
  await tap(page, "[data-camp=gear]");
  await checkScreen(page, problems, shot, { name: "camp_gear", where: "pets and tiles", settleMs: 300 });
  await tap(page, "[data-gear=pet-none]");
  expectThat(problems, (await readSave(page)).pet === null, "picking no pet did not change the save");
  expectThat(
    problems,
    (await page.locator("[data-action=pet]").count()) === 0,
    "the camp showed a pet with none picked",
  );
  await tap(page, "[data-gear=pet-add]");
  expectThat(problems, (await readSave(page)).pet === "add", "picking a won pet did not change the save");
  expectThat(
    problems,
    await page.locator("[data-gear=tiles-add]").isDisabled(),
    "a tile style was on offer before its chest was opened",
  );
  await tap(page, "[data-action=camp]");
};

const playWordLab = async ({ page, problems, shot }) => {
  await tap(page, "[data-camp=words]");
  await checkScreen(page, problems, shot, { name: "camp_words", where: "word lab", settleMs: 300 });
  const scrollsBefore = (await readSave(page)).scrolls;
  for (const round of [0, 1, 2, 3, 4]) {
    await page.waitForSelector(`[data-phase=words][data-round="${round}"]`);
    await tap(page, "[data-answer=correct]");
  }
  expectThat(
    problems,
    await appears(page, "[data-phase=words-done] [data-prizes]", 3000),
    "a perfect word lab gave no prize",
  );
  expectThat(problems, (await readSave(page)).scrolls === scrollsBefore + 1, "the word lab prize was not saved");
  await tap(page, "[data-action=camp]");
};

const shootTargets = async ({ page, problems, shot }) => {
  await tap(page, "[data-camp=practice]");
  await page.waitForSelector("[data-phase=practice-ready]");
  await checkScreen(page, problems, shot, {
    name: "camp_practice_ready",
    where: "target practice start",
    settleMs: 900,
  });
  await tap(page, "[data-action=start]");
  const target = Number(await page.locator(".cast-number").getAttribute("aria-label"));
  expectThat(problems, await makeOnPanel(page, target), "target practice dealt no pair for its number");
  expectThat(
    problems,
    await appears(page, "[data-score='1'], [data-score='2']"),
    "a hit in target practice did not score",
  );
  await checkScreen(page, problems, shot, { name: "camp_practice", where: "target practice", settleMs: 900 });
  await tap(page, "[data-action=camp]");
  await page.waitForSelector("[data-phase=hub]");
};

const EXTRAS = [openAChest, clearACave, visitFarLands, meetThePet, openTheBook, changeGear, playWordLab, shootTargets];

/** Everything around the battles that needs stars first: chests, caves, the far lands and the camp. */
export const extras = (page) => runLegs(page, "extras", EXTRAS);

/** The same screens on a 4:3 tablet, where the layout is only 40rem wide: nothing may overflow or shrink below a fingertip. */
export const tablet = async (page) => {
  const problems = [];
  const { shot } = screenshots(page, "tablet");
  await page.goto(base);
  await checkScreen(page, problems, shot, { name: "title", where: "tablet title", settleMs: 1500 });
  await tap(page, "[data-action=play]");
  await onScreen(page, "map");
  await checkScreen(page, problems, shot, { name: "map", where: "tablet map", settleMs: 600 });
  await tap(page, "[data-action=page]");
  await checkScreen(page, problems, shot, { name: "map_far", where: "tablet far map", settleMs: 500 });
  await tap(page, "[data-action=page]");
  await tap(page, "[data-chest=add]");
  await onScreen(page, "lock");
  await checkScreen(page, problems, shot, { name: "lock", where: "tablet chest lock", settleMs: 600 });
  await tap(page, "[data-action=map]");
  await onScreen(page, "map");
  await tap(page, "[data-action=campfire]");
  await onScreen(page, "campfire");
  await checkScreen(page, problems, shot, { name: "camp", where: "tablet camp", settleMs: 500 });
  for (const activity of ["book", "gear", "words"]) {
    await tap(page, `[data-camp=${activity}]`);
    await checkScreen(page, problems, shot, { name: `camp_${activity}`, where: `tablet ${activity}`, settleMs: 300 });
    await tap(page, "[data-action=camp]");
  }
  // The level with the most signs is the tightest fit for the tiles.
  for (const level of ["div_3", "big_2", "frac_3"]) {
    await page.goto(`${base}?level=${level}&seed=4`);
    await page.waitForFunction(() => window.__axiom?.state()?.hand.length > 0 && !window.__axiom.busy(), null, {
      timeout: 20000,
    });
    await checkScreen(page, problems, shot, {
      name: `battle_${level}`,
      where: `tablet battle ${level}`,
      settleMs: 900,
    });
  }
  return { problems };
};
