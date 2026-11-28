import { nextShieldConeFraction, shieldElapsed } from '../game-constants.js';
import { facingDirX, facingDirZ } from '../facing.js';
import { NO_SHADOW } from '../no-shadow.js';
import { Entity, ShaderMaterial, BLEND_NORMAL, CULLFACE_NONE, SEMANTIC_POSITION, SEMANTIC_NORMAL } from 'playcanvas';

// Shader sources live at module scope: both players' shields share one program
// (they differ only in the uColor uniform), so it is compiled once.
const SHIELD_VS = `
    attribute vec3 aPosition;
    attribute vec3 aNormal;

    uniform mat4 matrix_model;
    uniform mat4 matrix_viewProjection;
    uniform mat3 matrix_normal;

    varying vec3 vNormalW;
    varying vec3 vPositionW;
    varying vec3 vNormalObj;
    varying vec2 vOffsetXZ; // world-space XZ offset from the shield centre

    void main(void) {
        vec4 posW = matrix_model * vec4(aPosition, 1.0);
        vPositionW = posW.xyz;
        // The shield sits on its player, so the model matrix translation is the
        // centre: no separate position uniform is needed.
        vOffsetXZ = posW.xz - matrix_model[3].xz;
        vNormalW = normalize(matrix_normal * aNormal);
        vNormalObj = aNormal;
        gl_Position = matrix_viewProjection * posW;
    }
`;

const SHIELD_FS = `
    precision highp float;

    varying vec3 vNormalW;
    varying vec3 vPositionW;
    varying vec3 vNormalObj;
    varying vec2 vOffsetXZ;

    uniform vec3 uColor;
    uniform vec3 view_position; // set per camera by the engine
    uniform float uTime;
    uniform vec2 uFacing;    // unit facing on XZ (sin, cos of the player angle), computed on the CPU
    uniform float uConeCos;  // cos(current half cone angle), computed on the CPU
    uniform float uConeFrac;

    const float HEX_SCALE = 3.5;
    const float LINE_WIDTH = 0.08;
    const float FRESNEL_POWER = 2.5;
    const float PULSE_RATE = 1.5707963; // half a cycle per second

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

        vec2 hexUV = normalize(vNormalObj).xz * HEX_SCALE + vec2(uTime * 0.3, uTime * 0.5);
        vec2 hg = hexGrid(hexUV);
        float edgeDist = hg.x;
        float cellId = hg.y;

        float hexLine = 1.0 - smoothstep(0.0, LINE_WIDTH, edgeDist);
        float cellBright = mix(0.3, 1.0, cellId * 0.5 + 0.5);

        vec3 lineCol = uColor * 1.5;
        vec3 cellCol = uColor * cellBright * 0.4;
        vec3 baseCol = mix(cellCol, lineCol, hexLine);

        float pulse = 0.92 + 0.08 * sin(uTime * PULSE_RATE);

        vec3 rimColor = mix(uColor, vec3(1.0, 0.95, 0.98), 0.25) * (fresnel * 0.7);

        vec3 finalColor = baseCol * pulse + rimColor * 0.8;
        float alpha = clamp(hexLine * 0.6 + fresnel * 0.55 + 0.15, 0.0, 1.0);

        vec2 dirXZ = normalize(vOffsetXZ);
        float dp = dot(dirXZ, uFacing);

        float cellJitter = (cellId - 0.5) * 0.15;
        float lineJitter = (1.0 - smoothstep(0.0, LINE_WIDTH * 2.0, edgeDist)) * 0.06;
        float localCone = uConeCos + cellJitter - lineJitter;

        float coneAlpha = smoothstep(localCone - 0.06, localCone + 0.06, dp);
        alpha *= coneAlpha * uConeFrac;
        if (alpha < 0.01) discard;

        gl_FragColor = vec4(finalColor, alpha);
    }
`;

export function createShieldEntity(physics, id, color) {
  const mat = new ShaderMaterial({
    uniqueName: 'voronoiShield',
    attributes: { aPosition: SEMANTIC_POSITION, aNormal: SEMANTIC_NORMAL },
    vertexGLSL: SHIELD_VS,
    fragmentGLSL: SHIELD_FS,
  });
  mat.blendType = BLEND_NORMAL;
  mat.depthWrite = false;
  mat.cull = CULLFACE_NONE;
  mat.update();

  const entity = new Entity('shield' + id);
  // Material passed with the component, so the sphere is never built with the
  // default material first (the render system applies `material` before `type`).
  entity.addComponent('render', { type: 'sphere', material: mat, ...NO_SHADOW });
  entity.setLocalScale(1.4, 1.4, 1.4);
  entity.enabled = false;
  physics.app.root.addChild(entity);

  mat.setParameter('uColor', color);
  mat.setParameter('uTime', 0);
  mat.setParameter('uConeCos', 1);
  mat.setParameter('uConeFrac', 0);
  // Reused every frame so the facing upload allocates nothing.
  const facing = new Float32Array([0, 1]);
  mat.setParameter('uFacing', facing);

  return { entity, mat, facing, time: 0, coneFrac: 0, active: false, shieldCooldown: 0, playerAngle: 0, playerPos: { x: 0, y: 0, z: 0 } };
}

// Half angle of the fully open shield cone (the server blocks within a 100 degree cone).
const SHIELD_MAX_HALF_CONE = 50 * Math.PI / 180;

export function updateAllShields(physics, dt) {
  for (const sd of physics._playerShields.values()) {
    const coneFrac = nextShieldConeFraction(sd.coneFrac, sd.active, shieldElapsed(sd.shieldCooldown), dt);
    sd.coneFrac = coneFrac;
    if (coneFrac <= 0) {
      // Fully closed (or not raised): skip the draw instead of discarding every
      // fragment, and restart the pattern clock so uTime stays small. It only
      // ever counts one activation, so the scrolling hex UV keeps full float
      // precision however long the session runs.
      sd.entity.enabled = false;
      sd.time = 0;
      continue;
    }

    sd.time += dt;
    sd.entity.enabled = true;
    sd.entity.setPosition(sd.playerPos.x, sd.playerPos.y, sd.playerPos.z);

    const mat = sd.mat;
    mat.setParameter('uTime', sd.time);
    sd.facing[0] = facingDirX(sd.playerAngle);
    sd.facing[1] = facingDirZ(sd.playerAngle);
    mat.setParameter('uFacing', sd.facing);

    mat.setParameter('uConeCos', Math.cos(coneFrac * SHIELD_MAX_HALF_CONE));
    mat.setParameter('uConeFrac', coneFrac);
  }
}

export function destroyShield(physics, id) {
  const shield = physics._playerShields.get(id);
  if (shield) {
    if (shield.entity.parent) shield.entity.parent.removeChild(shield.entity);
    shield.entity.destroy();
    shield.mat.destroy();
    physics._playerShields.delete(id);
  }
}
