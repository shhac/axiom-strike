import type { LandId, Level, OpFamily } from "../engine/levels";
import { MONSTER_NAMES } from "./taunts";

export type Beat = {
  speaker: "enemy" | "hero";
  text: string;
  /** A worked example, drawn in the game's number glyphs. */
  sum?: string;
};

/** `land` sets the backdrop and `family` the monster that does the talking. */
export type Intro = {
  id: string;
  land: LandId;
  family: OpFamily;
  boss: boolean;
  name: string;
  beats: readonly Beat[];
};

const LAND_INTROS: Record<LandId, Intro> = {
  add: {
    id: "add",
    land: "add",
    family: "add",
    boss: false,
    name: MONSTER_NAMES.add.standard,
    beats: [
      { speaker: "enemy", text: "BLORP! I am Blobbert, and this is MY grove!" },
      {
        speaker: "enemy",
        text: "See the sword number above my head? That is my weakness. I will NEVER tell you what it... oh. Oops.",
      },
      { speaker: "hero", text: "Tap numbers that add up to the sword number, then STRIKE!", sum: "3+4=7" },
      {
        speaker: "enemy",
        text: "Well, the claw number is how hard I hit! Make THAT number and you block me. As if you could!",
      },
      { speaker: "hero", text: "More numbers in one sum means a bigger hit.", sum: "2+2+3=7" },
      {
        speaker: "hero",
        text: "And if the numbers left are no good, I shout UNFAIR! and swap them for new ones. Let's go!",
      },
    ],
  },
  sub: {
    id: "sub",
    land: "sub",
    family: "sub",
    boss: false,
    name: MONSTER_NAMES.sub.standard,
    beats: [
      { speaker: "enemy", text: "HALT! Sir Prickle guards these peaks. Adding alone will not save you here!" },
      {
        speaker: "enemy",
        text: "My weakness hides BETWEEN numbers. You would have to take one away from another. Far too tricky!",
      },
      { speaker: "hero", text: "Tap a number, pick the minus sign, then tap another.", sum: "9-4=5" },
      { speaker: "enemy", text: "Hmph. Just never go below zero. Even I cannot do that." },
    ],
  },
  mul: {
    id: "mul",
    land: "mul",
    family: "mul",
    boss: false,
    name: MONSTER_NAMES.mul.standard,
    beats: [
      { speaker: "enemy", text: "MWAHAHA! You thought adding was tough? I am CRYSTAMUL, master of MULTIPLICATION!" },
      { speaker: "enemy", text: "My weakness is far too BIG to reach by adding. You would need... times tables!" },
      { speaker: "hero", text: "Pick the times sign to multiply two numbers.", sum: "3×4=12" },
      {
        speaker: "hero",
        text: "Times after a plus wraps the plus in brackets. Tricky, so it hits extra hard!",
        sum: "(2+3)×4=20",
      },
    ],
  },
  div: {
    id: "div",
    land: "div",
    family: "div",
    boss: false,
    name: MONSTER_NAMES.div.standard,
    beats: [
      { speaker: "enemy", text: "Drip... drop... I am Dribble, and I split everything I touch." },
      { speaker: "enemy", text: "My weakness is small. Your numbers are huge. However will you share them out?" },
      { speaker: "hero", text: "Pick the divide sign to share a big number into equal parts.", sum: "12÷3=4" },
      { speaker: "enemy", text: "It only works if it splits evenly. No leftovers allowed down here!" },
    ],
  },
  big: {
    id: "big",
    land: "big",
    family: "mul",
    boss: false,
    name: MONSTER_NAMES.mul.standard,
    beats: [
      { speaker: "enemy", text: "Welcome to the GIANT Peaks! Up here every number is ENORMOUS. Even ours!" },
      { speaker: "enemy", text: "We ALL came. Slimes, spikes, sparks and drips. Plus, minus, times AND divide!" },
      {
        speaker: "hero",
        text: "Big numbers are just small ones stuck together. Use any sign you like!",
        sum: "30+25=55",
      },
      { speaker: "hero", text: "Times gets you there fast.", sum: "12×5=60" },
    ],
  },
  frac: {
    id: "frac",
    land: "frac",
    family: "frac",
    boss: false,
    name: MONSTER_NAMES.frac.standard,
    beats: [
      { speaker: "enemy", text: "I am Slicer, and nothing here is WHOLE. Not the pies. Not the numbers. Not YOU!" },
      { speaker: "enemy", text: "My weakness has a HALF in it. You cannot count that on your fingers!" },
      { speaker: "hero", text: "Two halves make a whole.", sum: "½+½=1" },
      { speaker: "hero", text: "So add the wholes, then the halves.", sum: "1½+1=2½" },
    ],
  },
};

const boss = (land: LandId, family: OpFamily, text: string): Intro => ({
  id: `${land}_boss`,
  land,
  family,
  boss: true,
  name: MONSTER_NAMES[family].boss,
  beats: [{ speaker: "enemy", text }],
});

const BOSS_INTROS: Record<LandId, Intro> = {
  add: boss("add", "add", "WHO DARES squelch into my throne room? I have ONE HUNDRED health. Bring your biggest sums!"),
  sub: boss("sub", "sub", "Every number you take away, I take personally. Now face the Peak Warden!"),
  mul: boss("mul", "mul", "Two times two times TROUBLE! My magic multiplies, and so will your problems!"),
  div: boss("div", "div", "I will split you from your stars! Only the sharpest sharing can sink me."),
  big: boss("big", "mul", "You climbed ALL this way? Then meet a GIANT helping of magic!"),
  frac: boss("frac", "frac", "I am three quarters cake and ONE HUNDRED percent furious. No seconds for you!"),
};

/** The scene to play before this level, if the player has not met its monsters yet. */
export const introFor = (level: Level, seen: readonly string[]): Intro | null => {
  const family = LAND_INTROS[level.region];
  if (!seen.includes(family.id)) return family;
  const bossIntro = BOSS_INTROS[level.region];
  const hasBoss = level.waves.some((wave) => wave.some((enemy) => enemy.kind === "boss"));
  return hasBoss && !seen.includes(bossIntro.id) ? bossIntro : null;
};
