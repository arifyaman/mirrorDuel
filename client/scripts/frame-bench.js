// Prints the draw calls and the JavaScript time of a frame for every quality
// preset, idle and in a fight, on the engine's null device (no GPU, no
// browser): `npm run bench` in client/.
//
// The draw calls are the ones a browser makes. The time is the engine and game
// JavaScript only, without the WebGL calls and without any GPU work, so it is
// a lower bound of the main-thread cost of a frame and says nothing about FPS.
//
// The frame includes the world-space health bars of ui.js (the HUD itself goes
// to a fake DOM), so the idle numbers are the scene's 17 / 26 / 44 plus the
// two health bars: 21 / 32 / 50.

import { createHeadlessGame, addHeadlessUi, idleFrame, fightFrame, totalDraws } from '../test-helpers/headless-game.js';
import { QUALITY_PRESETS } from '../src/quality.js';

const WARM_UP_FRAMES = 600;
const FRAMES = 6000;

async function measure(qualityName, step) {
  delete globalThis.document;
  const game = await createHeadlessGame(qualityName);
  await addHeadlessUi(game);
  for (let i = 0; i < WARM_UP_FRAMES; i++) step(game, i);
  let peak = 0;
  let sum = 0;
  let lights = 0;
  const start = performance.now();
  for (let i = 0; i < FRAMES; i++) {
    const draws = totalDraws(step(game, WARM_UP_FRAMES + i));
    sum += draws;
    if (draws > peak) peak = draws;
  }
  const ms = (performance.now() - start) / FRAMES;
  for (let i = 0; i < 60; i++) {
    step(game, WARM_UP_FRAMES + FRAMES + i);
    lights = Math.max(lights, game.lights());
  }
  return { avg: sum / FRAMES, peak, lights, ms };
}

console.log('preset  scenario  draws avg  draws peak  lights  JS ms/frame');
for (const qualityName of Object.keys(QUALITY_PRESETS)) {
  for (const [scenario, step] of [['idle', idleFrame], ['fight', fightFrame]]) {
    const r = await measure(qualityName, step);
    console.log(
      `${qualityName.padEnd(7)} ${scenario.padEnd(9)} ${r.avg.toFixed(1).padStart(9)}  ${String(r.peak).padStart(10)}  ${String(r.lights).padStart(6)}  ${r.ms.toFixed(3).padStart(11)}`
    );
  }
}
