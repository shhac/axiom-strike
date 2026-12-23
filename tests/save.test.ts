import { beforeEach, describe, expect, it, vi } from "vitest";

const KEY = "axiom-strike-save-v1";
const PROGRESS = JSON.stringify({ stars: { add_1: 3, add_2: 2 } });
const STARS = { add_1: 3, add_2: 2 };

const phone = vi.hoisted(() => ({ native: true, get: vi.fn(), set: vi.fn() }));
vi.mock("@capacitor/core", () => ({ Capacitor: { isNativePlatform: () => phone.native } }));
vi.mock("@capacitor/preferences", () => ({ Preferences: { get: phone.get, set: phone.set } }));
vi.mock("../src/ui/audio", () => ({ setAudioPrefs: () => undefined }));

const starsIn = (stored: string | undefined): unknown => JSON.parse(stored ?? "{}").stars;

/** Opens the game with `local` in the web view's storage, and hands back that storage. */
const launch = async (local: string | null) => {
  vi.resetModules();
  const storage = new Map(local === null ? [] : [[KEY, local]]);
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => void storage.set(key, value),
  });
  vi.stubGlobal("document", { documentElement: { dataset: {} } });
  const game = await import("../src/ui/save");
  return { ...game, storage };
};

const settled = async (game: { saveReady: Promise<void> }) => {
  await game.saveReady;
  await new Promise((done) => setTimeout(done));
};

const backedUp = () => phone.set.mock.calls.map(([{ value }]) => starsIn(value));

beforeEach(() => {
  phone.native = true;
  phone.get.mockReset().mockResolvedValue({ value: PROGRESS });
  phone.set.mockReset().mockResolvedValue(undefined);
});

describe("the phone's second copy of the save", () => {
  it("is put back when the web view's storage has been cleared", async () => {
    const game = await launch(null);
    await settled(game);
    expect(game.save.value.stars).toEqual(STARS);
    expect(starsIn(game.storage.get(KEY))).toEqual(STARS);
    expect(backedUp()).not.toContainEqual({});
  });

  it("is put back when what is in storage cannot be read", async () => {
    const game = await launch('{"stars":{"add_');
    await settled(game);
    expect(game.save.value.stars).toEqual(STARS);
    expect(backedUp()).not.toContainEqual({});
  });

  it("is put back on the next launch if the first was closed before it was read", async () => {
    phone.get.mockReturnValue(new Promise(() => undefined));
    const closed = await launch(null);
    const left = closed.storage.get(KEY) ?? null;
    phone.get.mockResolvedValue({ value: PROGRESS });
    const game = await launch(left);
    await settled(game);
    expect(game.save.value.stars).toEqual(STARS);
    expect(backedUp()).not.toContainEqual({});
  });

  it("is never written over when it could not be read, and comes back once it can be", async () => {
    phone.get.mockRejectedValue(new Error("not now"));
    const unlucky = await launch(null);
    await settled(unlucky);
    unlucky.updateSave((save) => ({ ...save, stars: { add_1: 1 } }));
    await settled(unlucky);
    expect(phone.set).not.toHaveBeenCalled();
    expect(starsIn(unlucky.storage.get(KEY))).toEqual({ add_1: 1 });

    phone.get.mockResolvedValue({ value: PROGRESS });
    const game = await launch(unlucky.storage.get(KEY) ?? null);
    await settled(game);
    expect(game.save.value.stars).toEqual(STARS);
  });

  it("does not undo progress it has not caught up with", async () => {
    const ahead = { add_1: 3, add_2: 3 };
    const game = await launch(JSON.stringify({ stars: ahead }));
    await settled(game);
    expect(game.save.value.stars).toEqual(ahead);
    expect(backedUp()).toEqual([ahead]);
  });

  it("does not bring back progress the player chose to erase", async () => {
    const game = await launch(PROGRESS);
    await settled(game);
    game.updateSave((save) => ({ ...save, stars: {} }));
    await settled(game);
    expect(backedUp().at(-1)).toEqual({});
  });

  it("is not kept in a browser", async () => {
    phone.native = false;
    const game = await launch(PROGRESS);
    await settled(game);
    expect(game.save.value.stars).toEqual(STARS);
    expect(phone.get).not.toHaveBeenCalled();
    expect(phone.set).not.toHaveBeenCalled();
  });
});
