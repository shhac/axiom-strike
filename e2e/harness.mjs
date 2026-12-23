export const base = process.env.BASE_URL ?? "http://localhost:5199/";
export const shotDir = process.env.SHOT_DIR ?? "";
const MIN_TOUCH = 48;

/** Taps are ignored while the curtain between screens is moving, so wait for it to clear first. */
export const tap = async (page, selector) => {
  await page.waitForFunction(() => !document.querySelector(".curtain"), null, { timeout: 5000 });
  await page.locator(selector).first().click({ force: true });
};

export const appears = (page, selector, timeout = 1500) =>
  page
    .waitForSelector(selector, { timeout })
    .then(() => true)
    .catch(() => false);

export const onScreen = (page, name) =>
  page.waitForFunction((wanted) => window.__axiom?.screen() === wanted, name, { timeout: 15000 });

export const idle = (page) =>
  page.waitForFunction(() => window.__axiom?.screen() === "battle" && !window.__axiom.busy(), null, {
    timeout: 15000,
  });

export const readSave = (page) => page.evaluate(() => window.__axiom.save());

export const readState = (page) => page.evaluate(() => window.__axiom.state());

export const watchErrors = (page) => {
  const errors = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(String(e)));
  return errors;
};

export const screenshots = (page, prefix) => {
  const taken = new Set();
  const shot = async (name) => shotDir && page.screenshot({ path: `${shotDir}/${prefix}_${name}.png` });
  const shotOnce = async (name) => {
    if (taken.has(name)) return;
    taken.add(name);
    await shot(name);
  };
  return { shot, shotOnce };
};

/**
 * Checked on every screen: visible buttons smaller than a fingertip, a way out that has strayed from
 * its corner or a button that goes back among the answers (a quick tapper would hit either), a
 * button that spills out of its panel, and whether the page scrolls.
 */
export const layoutProblems = (page, where) =>
  page.evaluate(
    ({ where, min }) => {
      // A spent tile is drawn smaller on purpose and cannot be tapped, so only live buttons count.
      const small = [...document.querySelectorAll("button:not(:disabled)")]
        .map((b) => ({ label: b.getAttribute("aria-label") ?? b.textContent, box: b.getBoundingClientRect() }))
        .filter(({ box }) => box.width > 0 && (Math.round(box.width) < min || Math.round(box.height) < min))
        .map(
          ({ label, box }) => `${where}: small button "${label}" ${Math.round(box.width)}x${Math.round(box.height)}`,
        );
      const strayed = [...document.querySelectorAll("[data-action=camp], [data-action=map]:not(.btn-go)")]
        .map((b) => b.getBoundingClientRect())
        .filter((box) => box.left > min || box.top > min)
        .map((box) => `${where}: the way out is at ${Math.round(box.left)},${Math.round(box.top)}, not in the corner`);
      const amongAnswers = [...document.querySelectorAll(".answers [data-action]")].map(
        (b) => `${where}: "${b.textContent}" sits among the answers`,
      );
      const spilled = [...document.querySelectorAll(".camp-sheet button")]
        .filter((b) => b.getBoundingClientRect().right > b.closest(".camp-sheet").getBoundingClientRect().right)
        .map((b) => `${where}: "${b.getAttribute("aria-label") ?? b.textContent}" spills out of its panel`);
      const root = document.documentElement;
      const overflow =
        root.scrollWidth > innerWidth || root.scrollHeight > innerHeight ? [`${where}: page overflows`] : [];
      return [...small, ...strayed, ...amongAnswers, ...spilled, ...overflow];
    },
    { where, min: MIN_TOUCH },
  );

/** Lets a screen settle, keeps a picture of it and checks its layout, so no screen gets one without the other. */
export const checkScreen = async (page, problems, shot, { name, where = name, settleMs }) => {
  await page.waitForTimeout(settleMs);
  await shot(name);
  problems.push(...(await layoutProblems(page, where)));
};

/** Taps through an intro scene, checking it once on the way. Returns how many beats were shown. */
const passIntro = async (page, problems, shot) => {
  await onScreen(page, "intro");
  await checkScreen(page, problems, shot, { name: "intro", settleMs: 400 });
  const step = async (beats) => {
    await page.waitForFunction(() => !document.querySelector(".curtain"));
    if ((await page.evaluate(() => window.__axiom.screen())) !== "intro") return beats;
    await tap(page, "[data-screen=intro]");
    await page.waitForTimeout(150);
    return step(beats + 1);
  };
  return step(0);
};

export const openFromTitle = async (page, url, level, problems, shot) => {
  await page.goto(url);
  await checkScreen(page, problems, shot, { name: "title", settleMs: 1500 });
  await tap(page, "[data-action=play]");
  await onScreen(page, "map");
  await checkScreen(page, problems, shot, { name: "map", settleMs: 500 });
  await tap(page, `[data-level=${level}]`);
  const beats = await passIntro(page, problems, shot);
  if (beats < 3) problems.push(`intro for ${level}: only ${beats} beats shown`);
};

export const expectThat = (problems, ok, message) => {
  if (!ok) problems.push(message);
};

/** Plays one leg after another on the same page, each starting where the one before left off. */
export const runLegs = async (page, prefix, legs) => {
  const problems = [];
  const stage = { page, problems, ...screenshots(page, prefix) };
  for (const leg of legs) await leg(stage);
  return { problems };
};
