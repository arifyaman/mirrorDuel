import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { FIREBALL_CORE_VS, FIREBALL_CORE_FS } from '../src/fireball-shader.js';
import { CRESCENT_VS, CRESCENT_FS } from '../src/slash-shader.js';
import { SHIELD_VS, SHIELD_FS } from '../src/shield-shader.js';

// Compiles the engine-free shader strings with glslangValidator as GLSL ES 1.00,
// the dialect they are written in (the engine adds its own preamble at runtime).
// Optional: skipped on machines without the binary.
const VALIDATOR = 'glslangValidator';
const available = spawnSync(VALIDATOR, ['--version']).status === 0;

const SHADERS = [
  { name: 'fireball core vertex', stage: 'vert', src: FIREBALL_CORE_VS },
  { name: 'fireball core fragment', stage: 'frag', src: FIREBALL_CORE_FS },
  { name: 'slash crescent vertex', stage: 'vert', src: CRESCENT_VS },
  { name: 'slash crescent fragment', stage: 'frag', src: CRESCENT_FS },
  { name: 'shield vertex', stage: 'vert', src: SHIELD_VS },
  { name: 'shield fragment', stage: 'frag', src: SHIELD_FS },
];

for (const { name, stage, src } of SHADERS) {
  test(`${name} shader compiles`, { skip: !available && `${VALIDATOR} not installed` }, () => {
    const result = spawnSync(VALIDATOR, ['--stdin', '-S', stage], {
      input: `#version 100\n${src}`,
      encoding: 'utf8',
    });
    assert.equal(result.status, 0, result.stdout + result.stderr);
  });
}
