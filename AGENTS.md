# Axiom Strike

## Project Overview

Educational math fighting game for phones/tablets (Android + iOS, landscape), targeting ages ~6-12.

- **Stack:** TypeScript + Vite + Preact, DOM/CSS rendering, packaged with Capacitor. The original Defold/Lua build is preserved only as the git tag `defold-final`.
- **Device floor:** base Samsung Galaxy S21 and newer
- **Art style:** bright pixel art with manga energy, generated as one consistent set (sources in `art-src/`)
- **Monetisation:** Upfront paid, structured for future operation-type DLC (nothing gated in v1)
- **Target markets:** UK, Canada, Australia, USA

## Commands

- `pnpm dev` — dev server
- `pnpm test` — engine rules, dealing promise, simulated players (vitest)
- `pnpm typecheck` — `tsc --noEmit`
- `pnpm build && pnpm preview --port 5198` then `BASE_URL=http://localhost:5198/ pnpm e2e` — plays whole levels through the real UI on an emulated S21 with 4x CPU throttle; fails on console errors, overflow, small touch targets, slow frames, long stalls. Set `SHOT_DIR=.ai-cache/shots` to save screenshots, and look at them.

- `pnpm android` — debug APK (needs `JAVA_HOME` and `ANDROID_HOME`; see README)
- `pnpm ios` — compiles the iOS app for the simulator, unsigned (needs Xcode); `pnpm ios:open` opens it in Xcode to run or archive

## Layout

- `src/engine/` — pure, seeded, no DOM. `battle.ts` is a reducer returning steps (state + event), and the one file to import a battle from. Behind it: `battleState.ts` (the types and questions about a state), `waves.ts` (monsters arriving, hands dealt), `answers.ts` (hints and the Unfair! call).
- `src/engine/progress.ts` is the save (stars, ratings, items, settings) and `saveParser.ts` reads a stored one back, tolerating anything malformed; `skill.ts` the ratings and tiers; `campfire.ts` the reading rules.
- `src/engine/board.ts` is the sum being built from a hand of tiles, shared by the battle and the mini games: `lock.ts` (star chests), `practice.ts` (target practice), `cave.ts` ("Impossible or not?"), `words.ts` (word lab).
- `src/engine/reasonable.ts` — which right answers a child could be expected to see; `solver.ts` takes it as an option. The Unfair! call, hints, ratings and caves all go by it.
- `src/engine/levels.ts` — six lands (`LandId`) of five levels; monster families (`OpFamily`) are a separate thing. `Level.grain` is 0.5 or 0.25 in Fraction Fields.
- `src/content/` — intro scenes, wave taunts, reading passages, word parts, monster facts, pet and tile-style names.
- `art-src/` — generated art sources. `slice-anim.sh` cuts the character animation sheets into the strips in `public/assets/chars/anim/`; `slice-glyphs.sh` cuts glyphs, icons and backgrounds.
- `src/ui/` — Preact components; `save.ts` is the only place that touches storage; `store.ts` plays steps one at a time; `fx.ts` animates each event.
- `tests/` — vitest, including policy bots in `bots.ts` that guard game balance (`balance.test.ts`, the slow one).
- `e2e/` — Playwright playthrough, run by `playthrough.mjs` (`harness.mjs` holds the checks made on every screen, `player.mjs` plays battles): title → map → intro → a level in each region, direct `?level=` runs for quirks, a boss and the far lands, a journey through campfire, items, pause and settings, and an "extras" run from a stored save through a chest, a cave, the far map and the camp.
- `android/` — Capacitor project. `android/local.properties` is machine-specific and not committed.
- `ios/` — Capacitor project (Swift Package Manager, no CocoaPods). Landscape lock, hidden status bar and version are in `ios/App/App/Info.plist` and the Xcode project; keep the version in step with `package.json` and Android.

## Working rules

- Any rule change goes in `docs/GAME_DESIGN.md` in the same change. That doc describes the game as built.
- Balance changes must keep the simulated-player tests passing; if a threshold has to move, say why.
- Visual changes are not done until a screenshot at 800x360 has been looked at.
- Sizes are in rem (1rem = min(height/22.5, width/40)). Touch targets stay >= 3rem.
- Keep it iOS-safe: no audio element volume (use the gain node in `audio.ts`), MP3 only, no storage access outside `save.ts`.
- All audio and art must be CC0 or generated for this project; credit audio in `public/assets/audio/CREDITS.md`.

## Key Documents

- [Game Design Document](docs/GAME_DESIGN.md) — rules as built, pillars, open questions
- [Wave Structure](docs/WAVE_STRUCTURE.md) — session pacing research
- [Adaptive Difficulty](docs/ADAPTIVE_DIFFICULTY.md) — research behind the ratings in `src/engine/skill.ts`
- [Reading Corpus Pipeline](docs/READING_CORPUS_PIPELINE.md) — PD sources, chunking, question generation
- [Art Direction](docs/ART_DIRECTION_RESEARCH.md) — visual style, colour palettes, age-spanning design
- [Recovery Balance](docs/RECOVERY_BALANCE.md) — effort-based reward idea, now applied to campfire items

## Not built yet

A run of the iOS app on a simulator or device and its App Store signing (see "iOS" under Technology in the design doc), hero outfits (hats, capes), a combo meter, analytics.
