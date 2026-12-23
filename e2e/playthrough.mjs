// Plays the game through the real UI with the solver choosing moves, on an emulated Galaxy S21 in
// landscape with the CPU slowed 4x. Reports frame times and layout problems, and walks the
// screens around the battles: intro scenes, campfire, items, pause and settings.
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";
import { extras, RICH_SAVE, tablet } from "./extras.mjs";
import { base, openFromTitle, shotDir, watchErrors } from "./harness.mjs";
import { journey } from "./journey.mjs";
import { playLevel } from "./player.mjs";

// These start at the title screen and pick their level on the map, as a player would.
const levelRuns = [
  { name: "addition-1", level: "add_1", query: "?seed=7" },
  { name: "subtraction-1", level: "sub_1", query: "?seed=11" },
  { name: "multiplication-1", level: "mul_1", query: "?seed=5" },
  { name: "division-1", level: "div_1", query: "?seed=3" },
];

const DIRECT_RUNS = [
  ["add_2&seed=9", "add_3&seed=4"],
  ["sub_4&seed=2", "div_5&seed=1"],
  ["big_1&seed=6", "frac_3&seed=8"],
];

const browser = await chromium.launch();
if (shotDir) mkdirSync(shotDir, { recursive: true });

const PHONE = { width: 800, height: 360 };
const TABLET = { width: 1024, height: 768 };

/** Every run gets its own storage, so saved progress never leaks from one into the next, and its console watched. */
const withPage = async (run, startingSave, viewport = PHONE) => {
  const context = await browser.newContext({
    viewport,
    deviceScaleFactor: 3,
    hasTouch: true,
    isMobile: true,
  });
  if (startingSave) {
    await context.addInitScript((stored) => {
      if (!localStorage.getItem("axiom-strike-save-v1")) localStorage.setItem("axiom-strike-save-v1", stored);
    }, JSON.stringify(startingSave));
  }
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  const errors = watchErrors(page);
  const result = await run(page);
  await context.close();
  const loud = errors.length > 0 ? [`console errors ${JSON.stringify(errors)}`] : [];
  return { ...result, problems: [...result.problems, ...loud] };
};

// `ONLY=extras` (or journey, levels, direct) runs one part, for working on that part.
const only = process.env.ONLY;
const wanted = (part) => !only || only === part;

const results = [];
for (const run of wanted("levels") ? levelRuns : []) {
  const result = await withPage((page) =>
    playLevel(page, run.name, (problems, shot) => openFromTitle(page, base + run.query, run.level, problems, shot)),
  );
  results.push({ name: run.name, ...result });
}

// The developer shortcut: straight into a battle from the address bar, with no intro. These cover
// what the first levels do not: helmets, a monster that hates plus, a boss, and the far lands.
// Not timed: skipping the title means the first tap also has to wake the sound system, and they
// run side by side.
const directRun = (query) =>
  withPage((page) =>
    playLevel(page, `direct-${query}`, () => page.goto(`${base}?level=${query}`), { timed: false }),
  ).then((result) => ({ name: `direct ${query}`, ...result }));

for (const pair of wanted("direct") ? DIRECT_RUNS : []) results.push(...(await Promise.all(pair.map(directRun))));
if (wanted("journey")) results.push({ name: "journey", ...(await withPage(journey)) });
if (wanted("tablet")) results.push({ name: "tablet", ...(await withPage(tablet, RICH_SAVE, TABLET)) });
if (wanted("extras")) results.push({ name: "extras", ...(await withPage(extras, RICH_SAVE)) });
await browser.close();

const problems = results.flatMap((result) => result.problems.map((problem) => `${result.name}: ${problem}`));
const rightCalls = results.reduce((sum, result) => sum + (result.outcome?.calls.right ?? 0), 0);
if (rightCalls === 0 && wanted("levels")) problems.push("no Unfair call was ever right, so its reward was never seen");
console.log(JSON.stringify(results, null, 1));
if (problems.length) {
  console.error("FAILED\n" + problems.join("\n"));
  process.exit(1);
}
console.log("OK");
