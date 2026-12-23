import { useEffect, useState } from "preact/hooks";
import { PASSAGES } from "../content/passages";
import { pickPassage } from "../engine/campfire";
import { createRng } from "../engine/rng";
import { icon } from "./assets";
import { playMusic, playSfx } from "./audio";
import { Book } from "./campfire/Book";
import { CampPet } from "./campfire/CampPet";
import { Gear } from "./campfire/Gear";
import { Hub } from "./campfire/Hub";
import { PracticeGame } from "./campfire/Practice";
import { Story } from "./campfire/Story";
import { Words } from "./campfire/Words";
import { BackToCamp, BackToMap, OnToMap, Streak } from "./common";
import { campActivity, type Activity } from "./nav";
import { save } from "./save";
import { randomSeed } from "./seed";

const Bag = () => (
  <div class="bag" aria-label={`${save.value.potions} potions, ${save.value.scrolls} hint scrolls`}>
    <span data-bag="potions">
      <img src={icon("potion")} alt="" />
      {save.value.potions}
    </span>
    <span data-bag="scrolls">
      <img src={icon("hint")} alt="" />
      {save.value.scrolls}
    </span>
    <Streak days={save.value.streak.days} />
  </div>
);

const FireIsLow = () => (
  <div class="scroll-card scroll-done" data-phase="empty">
    <h1>The fire is low</h1>
    <p class="scroll-answer">Win a level and a new story will be waiting here.</p>
    <div class="result-buttons">
      <OnToMap />
    </div>
  </div>
);

const newStory = () => {
  const seed = randomSeed();
  const passageId = pickPassage(save.value, createRng(seed));
  const passage = PASSAGES[passageId];
  return passage ? { seed, passageId, passage } : null;
};

const StoryTime = () => {
  const [story, setStory] = useState(() => (save.value.stories > 0 ? newStory() : null));
  const another = () => {
    playSfx("page");
    setStory(newStory());
  };
  return story ? <Story key={story.seed} {...story} another={another} /> : <FireIsLow />;
};

export const CampfireScreen = () => {
  useEffect(() => playMusic("music_calm"), []);
  const activity = campActivity.value;
  const open = (next: Activity) => (campActivity.value = next);
  // Target practice needs the whole screen for its tiles, like a battle.
  if (activity === "practice") return <PracticeGame />;
  return (
    <div class="screen campfire" data-screen="campfire">
      <div class="campfire-art" />
      {activity === null ? <BackToMap /> : <BackToCamp />}
      <header class="campfire-head">
        <h1>Camp</h1>
        <Bag />
      </header>
      {save.value.pet && <CampPet land={save.value.pet} />}
      {activity === null && <Hub save={save.value} open={open} />}
      {activity === "story" && <StoryTime />}
      {activity === "book" && <Book save={save.value} />}
      {activity === "gear" && <Gear save={save.value} />}
      {activity === "words" && <Words />}
    </div>
  );
};
