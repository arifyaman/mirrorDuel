// GLSL for the shield sphere. Both players' shields share one program (they
// differ only in the uColor uniform), so it is compiled once.
// Plain strings with no engine import, so the uniform and varying lists can
// be unit-tested against what physics/shields.js sets on the material.

// Uniforms physics/shields.js must set on each shield's material.
// The colour is the player's and is written once at creation.
export const SHIELD_COLOR_UNIFORMS = ['uColor'];
// The other four follow the shield's clock, facing and cone and are rewritten
// every frame the shield is drawn.
export const SHIELD_ANIMATED_UNIFORMS = ['uTime', 'uFacing', 'uConeCos', 'uConeFrac'];
export const SHIELD_UNIFORMS = [...SHIELD_COLOR_UNIFORMS, ...SHIELD_ANIMATED_UNIFORMS];

// Numbers of the cone edge in the fragment stage. shield-mesh.js derives from
// them how much of the sphere can ever be visible, so they are named here.
// How far the cone edge moves in and out from cell to cell (full width, in cosine).
export const SHIELD_CELL_JITTER = 0.15;
// How far the hex lines reach past the cone edge.
export const SHIELD_LINE_JITTER = 0.06;
// Half width of the soft cone edge.
export const SHIELD_CONE_EDGE = 0.06;

export const SHIELD_VS = `
    attribute vec3 aPosition;
    attribute vec3 aNormal;

    uniform mat4 matrix_model;
    uniform mat4 matrix_viewProjection;
    uniform mat3 matrix_normal;
    uniform float uTime;

    const float PULSE_RATE = 1.5707963; // half a cycle per second

    varying vec3 vNormalW;
    varying vec3 vPositionW;
    varying vec2 vOffsetXZ; // world-space XZ offset from the shield centre
    // Time-only terms, the same for every vertex, so the fragment stage needs
    // neither uTime nor a sin for them: xy = pattern scroll, z = brightness pulse.
    varying vec3 vAnim;

    void main(void) {
        vec4 posW = matrix_model * vec4(aPosition, 1.0);
        vPositionW = posW.xyz;
        // The shield sits on its player, so the model matrix translation is the
        // centre: no separate position uniform is needed.
        vOffsetXZ = posW.xz - matrix_model[3].xz;
        vNormalW = normalize(matrix_normal * aNormal);
        vAnim = vec3(uTime * 0.3, uTime * 0.5, 0.92 + 0.08 * sin(uTime * PULSE_RATE));
        gl_Position = matrix_viewProjection * posW;
    }
`;

export const SHIELD_FS = `
    precision highp float;

    varying vec3 vNormalW;
    varying vec3 vPositionW;
    varying vec2 vOffsetXZ;
    varying vec3 vAnim;

    uniform vec3 uColor;
    uniform vec3 view_position; // set per camera by the engine
    uniform vec2 uFacing;    // unit facing on XZ (sin, cos of the player angle), computed on the CPU
    uniform float uConeCos;  // cos(current half cone angle), computed on the CPU
    uniform float uConeFrac;

    const float HEX_SCALE = 3.5;
    const float LINE_WIDTH = 0.08;
    const float FRESNEL_POWER = 2.5;
    const float CELL_JITTER = ${SHIELD_CELL_JITTER};
    const float LINE_JITTER = ${SHIELD_LINE_JITTER};
    const float CONE_EDGE = ${SHIELD_CONE_EDGE};

    vec2 hexGrid(vec2 p) {
        const vec2 r = vec2(1.0, 1.7320508);
        vec2 h = r * 0.5;
        vec2 a = mod(p, r) - h;
        vec2 b = mod(p - h, r) - h;
        vec2 gv = dot(a, a) < dot(b, b) ? a : b;
        vec2 ag = abs(gv);
        float edgeDist = 0.5 - max(ag.x, ag.x * 0.5 + ag.y * 0.866);
        vec2 id = p - gv;
        float cellId = fract(sin(dot(id, vec2(12.9898, 78.233))) * 43758.5453);
        return vec2(edgeDist, cellId);
    }

    void main(void) {
        vec3 N = normalize(vNormalW);
        vec3 V = normalize(view_position - vPositionW);
        float ndv = abs(dot(N, V));
        float fresnel = pow(1.0 - ndv, FRESNEL_POWER);

        // The pattern is laid out by the world-space normal, so it stays put
        // while the shield mesh turns with the player.
        vec2 hexUV = N.xz * HEX_SCALE + vAnim.xy;
        vec2 hg = hexGrid(hexUV);
        float edgeDist = hg.x;
        float cellId = hg.y;

        float hexLine = 1.0 - smoothstep(0.0, LINE_WIDTH, edgeDist);
        float cellBright = mix(0.3, 1.0, cellId * 0.5 + 0.5);

        vec3 lineCol = uColor * 1.5;
        vec3 cellCol = uColor * cellBright * 0.4;
        vec3 baseCol = mix(cellCol, lineCol, hexLine);

        vec3 rimColor = mix(uColor, vec3(1.0, 0.95, 0.98), 0.25) * (fresnel * 0.7);

        vec3 finalColor = baseCol * vAnim.z + rimColor * 0.8;
        float alpha = clamp(hexLine * 0.6 + fresnel * 0.55 + 0.15, 0.0, 1.0);

        vec2 dirXZ = normalize(vOffsetXZ);
        float dp = dot(dirXZ, uFacing);

        float cellJitter = (cellId - 0.5) * CELL_JITTER;
        float lineJitter = (1.0 - smoothstep(0.0, LINE_WIDTH * 2.0, edgeDist)) * LINE_JITTER;
        float localCone = uConeCos + cellJitter - lineJitter;

        float coneAlpha = smoothstep(localCone - CONE_EDGE, localCone + CONE_EDGE, dp);
        alpha *= coneAlpha * uConeFrac;
        if (alpha < 0.01) discard;

        gl_FragColor = vec4(finalColor, alpha);
    }
`;

