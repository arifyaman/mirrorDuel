// Prints the memory a frame allocates on the engine's null device, idle and in
// a fight, and how much of it comes from the game's own code: `npm run
// bench:alloc` in client/.
//
// Uses V8's sampling heap profiler, so the numbers are estimates (within a few
// percent between runs) and belong to this JavaScript engine: how many numbers
// get boxed depends on what the optimiser inlines. Allocation is attributed to
// the function it is inlined into, so engine calls made by the game's effect
// code count as the game's. The harness's own snapshot objects are left out.

import inspector from 'node:inspector';
import { createHeadlessGame, addHeadlessUi, idleFrame, fightFrame } from '../test-helpers/headless-game.js';

const WARM_UP_FRAMES = 2000;
const FRAMES = 3000;
const TOP = 8;

const session = new inspector.Session();
session.connect();
const post = (method, params) => new Promise((resolve, reject) => {
  session.post(method, params, (err, result) => (err ? reject(err) : resolve(result)));
});

async function measure(step) {
  delete globalThis.document;
  const game = await createHeadlessGame('high');
  await addHeadlessUi(game);
  for (let i = 0; i < WARM_UP_FRAMES; i++) step(game, i);
  await post('HeapProfiler.startSampling', {
    samplingInterval: 256,
    includeObjectsCollectedByMajorGC: true,
    includeObjectsCollectedByMinorGC: true,
  });
  for (let i = 0; i < FRAMES; i++) step(game, WARM_UP_FRAMES + i);
  const { profile } = await post('HeapProfiler.stopSampling');

  let total = 0;
  let own = 0;
  const byFunction = new Map();
  const walk = (node) => {
    const url = node.callFrame.url;
    const harness = url.includes('/test-helpers/') || url.includes('/scripts/');
    if (node.selfSize > 0 && !harness) {
      total += node.selfSize;
      if (url.includes('/client/src/')) {
        own += node.selfSize;
        const name = `${node.callFrame.functionName || '(anonymous)'} (${url.split('/client/src/')[1]})`;
        byFunction.set(name, (byFunction.get(name) || 0) + node.selfSize);
      }
    }
    node.children.forEach(walk);
  };
  walk(profile.head);
  const top = [...byFunction].sort((a, b) => b[1] - a[1]).slice(0, TOP);
  return { total: total / FRAMES, own: own / FRAMES, top: top.map(([name, size]) => [name, size / FRAMES]) };
}

for (const [scenario, step] of [['idle', idleFrame], ['fight', fightFrame]]) {
  const r = await measure(step);
  console.log(`${scenario}: ${Math.round(r.total)} bytes per frame, ${Math.round(r.own)} of them from client/src`);
  for (const [name, size] of r.top) console.log(`  ${String(Math.round(size)).padStart(6)}  ${name}`);
}
session.disconnect();
