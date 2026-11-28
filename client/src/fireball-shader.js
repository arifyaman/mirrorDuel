// GLSL for the fireball core, shared by every fireball of both players.
// Plain strings with no engine import, so the uniform and varying lists can
// be unit-tested against what projectiles.js sets per mesh instance.

// Uniforms projectiles.js must set on each fireball's mesh instance. The
// material is shared, so none of them has a sane default.
export const FIREBALL_CORE_UNIFORMS = ['uTime', 'uSeed', 'uColorCore', 'uColorEdge'];

// Everything that does not need per-pixel precision is worked out here: the
// facing term (N.V) and the two time-only brightness waves. The core is a
// finely tessellated sphere drawn a few dozen pixels wide, so interpolating
// N.V across a triangle is indistinguishable from normalising per pixel.
export const FIREBALL_CORE_VS = `
    attribute vec3 aPosition;
    attribute vec3 aNormal;

    uniform mat4 matrix_model;
    uniform mat4 matrix_viewProjection;
    uniform mat3 matrix_normal;
    uniform vec3 view_position; // set per camera by the engine
    uniform float uTime;
    uniform float uSeed;

    // x: N.V facing term (1 at the centre of the disc, 0 on the rim)
    // y: hotspot glow strength, flickering fast
    // z: overall brightness, pulsing slowly
    varying vec3 vShade;

    void main(void) {
      vec4 posW = matrix_model * vec4(aPosition, 1.0);
      vec3 N = normalize(matrix_normal * aNormal);
      vec3 V = normalize(view_position - posW.xyz);

      float flicker = 0.88 + 0.12 * sin(uTime * 26.0 + uSeed * 6.2831);
      float pulse = 0.93 + 0.07 * sin(uTime * 7.0 + uSeed * 3.0);

      vShade = vec3(clamp(dot(N, V), 0.0, 1.0), 0.6 * flicker, pulse);
      gl_Position = matrix_viewProjection * posW;
    }
  `;

export const FIREBALL_CORE_FS = `
    precision highp float;

    varying vec3 vShade;

    uniform vec3 uColorCore;
    uniform vec3 uColorEdge;

    void main(void) {
      float ndv = vShade.x;
      float fresnel = pow(1.0 - ndv, 2.2);
      float hotspot = pow(ndv, 5.0);

      vec3 col = mix(uColorEdge, uColorCore, hotspot);
      col += uColorCore * hotspot * vShade.y;
      col *= vShade.z;

      // fresnel is in 0..1, so alpha stays in 0.82..1 without a clamp
      gl_FragColor = vec4(col, 0.82 + fresnel * 0.18);
    }
  `;
