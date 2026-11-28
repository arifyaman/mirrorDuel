// GLSL for the slash crescent, shared by every slash of both players.
// Plain strings with no engine import, so the uniform and varying lists can
// be unit-tested against what effects.js sets per mesh instance.

// Uniforms effects.js must set on each slash's mesh instance. The material is
// shared, so none of them has a sane default.
// The animated three follow from the slash's age and are rewritten every frame.
export const SLASH_ANIMATED_UNIFORMS = ['uTime', 'uSweep', 'uAlpha'];
// The colour pair is the slashing player's and is written once at spawn.
export const SLASH_COLOR_UNIFORMS = ['uColorCore', 'uColorEdge'];
export const SLASH_UNIFORMS = [...SLASH_ANIMATED_UNIFORMS, ...SLASH_COLOR_UNIFORMS];

export const CRESCENT_VS = `
  attribute vec3 aPosition;
  attribute vec2 aUv0;

  uniform mat4 matrix_model;
  uniform mat4 matrix_viewProjection;

  varying vec2 vUv;

  void main(void) {
    vUv = aUv0;
    gl_Position = matrix_viewProjection * matrix_model * vec4(aPosition, 1.0);
  }
`;

// vUv.x runs along the arc (sweep direction), vUv.y from the inner edge (0) to the outer edge (1).
export const CRESCENT_FS = `
  precision mediump float;

  varying vec2 vUv;

  uniform float uTime;
  uniform float uAlpha;
  uniform float uSweep;
  uniform vec3 uColorCore;
  uniform vec3 uColorEdge;

  const float SWEEP_EDGE = 0.021;

  void main(void) {
    float u = vUv.x;
    float v = vUv.y;

    float reveal = smoothstep(u + SWEEP_EDGE, u - SWEEP_EDGE, uSweep);
    float endFade = smoothstep(0.0, 0.05, u) * smoothstep(1.0, 0.95, u);

    vec3 col = mix(uColorEdge, uColorCore, pow(v, 1.6));

    // Outer rim (v^4) and travelling streaks (s^6) both add core colour;
    // the integer powers are plain multiplies instead of pow().
    float v2 = v * v;
    float streak = sin(u * 40.0 - uTime * 9.0) * 0.5 + 0.5;
    float streak2 = streak * streak;
    col += (v2 * v2 * 1.4 + streak2 * streak2 * streak2 * 0.35) * uColorCore;

    float alpha = reveal * endFade * uAlpha * smoothstep(0.0, 0.25, v);

    gl_FragColor = vec4(col, alpha);
  }
`;
