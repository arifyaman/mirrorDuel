import {
  Color, Entity, StandardMaterial, Vec3, CameraFrame, TONEMAP_ACES, BLEND_NORMAL,
  Mesh, MeshInstance,
  SHADOW_PCF1_32F, SHADOW_PCF3_32F, SHADOW_PCF5_32F
} from 'playcanvas';
import { prefersReducedMotion } from './reduced-motion.js';
import { NO_SHADOW } from './no-shadow.js';
import { sameObstacleMap } from './obstacle-grid.js';
import { buildObstacleGeometry } from './obstacle-mesh.js';
import { buildBoxGeometry, majorGridBoxes, minorGridBoxes } from './grid-mesh.js';
import { QUALITY_PRESETS, DEFAULT_QUALITY } from './quality.js';
import { bloomGain, referenceSizeScale } from './bloom-brightness.js';
import { applyLightClusterSettings } from './light-clusters.js';

// Engine shadow filter for each quality.js shadowType name.
const SHADOW_FILTERS = {
  pcf1: SHADOW_PCF1_32F,
  pcf3: SHADOW_PCF3_32F,
  pcf5: SHADOW_PCF5_32F
};

// Bloom strength when the preset has bloom on (0 switches the pass off).
const BLOOM_INTENSITY = 0.10;

// Camera shake: a short, decaying positional wobble used as hit feedback. It is
// purely cosmetic - the offset is added on top of the follow position just for the
// rendered frame and removed again at 'frameend', so the follow lerp and the mouse
// aim raycast (which run between frames) always see the unshaken camera.
const SHAKE_DURATION = 0.24;      // seconds until the wobble has fully decayed
const SHAKE_AMPLITUDE = 0.14;     // world units at strength 1
const SHAKE_MAX_STRENGTH = 2;
const SHAKE_FREQ_X = 71;          // rad/s, deliberately not multiples of each other
const SHAKE_FREQ_Y = 97;

export class Scene {
  // `quality` is a preset from quality.js (the ?quality= URL switch).
  constructor(app, quality = QUALITY_PRESETS[DEFAULT_QUALITY]) {
    this.app = app;
    this.quality = quality;
    // The pixel ratio cap the canvas is really sized with. game.js lowers it
    // below the preset's in a window that is over the preset's pixel budget.
    this.pixelRatioCap = quality.maxPixelRatio;
    this.cameraNode = null;
    this.cameraComponent = null;
    this.cameraOffset = { x: 0, y: 10, z: 16 };
    this.cameraBaseY = 10;
    this.cameraBaseZ = 16;
    this.cameraFollowFactor = 0.4;
    this._playerPositions = [];
    this.cameraTargetMid = { x: 0, y: 0, z: 0 };
    this.obstacleEntity = null; // every obstacle cube of the map, as one mesh
    // The map the current cubes were built from (null = empty arena).
    this.obstacleGrid = null;
    this.obstacleGridWidth = 0;
    this.obstacleGridHeight = 0;
    this.obstacleMaterial = null; // shared by every obstacle cube, built on the first map
    this.cameraFrame = null; // post-processing, built by applyPostProcessing()
    this._shakeTime = 0;
    this._shakeStrength = 0;
    this._shakeApplied = false;
    this._cameraRest = new Vec3();
    this.app.on('frameend', this._removeCameraShake, this);
    this.createFloor();
    this.createCamera();
    this.createLighting();
    this.createBoundaryWalls();
  }

  createFloor() {
    const floor = new Entity('floor');
    floor.setLocalScale(20, 0.05, 20);
    floor.setPosition(0, -0.5, 0);
    const floorMaterial = new StandardMaterial();
    floorMaterial.diffuse = new Color(0.12, 0.12, 0.18);
    floorMaterial.roughness = 0.6;
    floorMaterial.metalness = 0.1;
    floorMaterial.update();
    // Every box in the scene gets its material with its render component, so
    // it is built with it instead of with the default material and then swapped.
    floor.addComponent('render', { type: 'box', material: floorMaterial });
    this.app.root.addChild(floor);

    // Grid lines: thin boxes lying on the floor, the two centre lines brighter
    // than the rest. Each set is one merged mesh (grid-mesh.js), so the grid
    // is 2 draw calls per pass instead of 34. The lines glow, so they stay
    // out of the sun's shadow pass (NO_SHADOW).
    const gridMaterial = new StandardMaterial();
    gridMaterial.diffuse = new Color(0.0, 0.8, 0.3);
    gridMaterial.emissive = new Color(0.0, 0.5, 0.2);
    gridMaterial.emissiveIntensity = 0.5;
    gridMaterial.roughness = 0.5;
    gridMaterial.update();

    // Created after gridMaterial on purpose: opaque draws are ordered by
    // material id, highest first, so the minor lines are drawn before the
    // centre lines and the centre lines win where the two cross, as before.
    const minorGridMaterial = gridMaterial.clone();
    minorGridMaterial.diffuse = new Color(0.0, 0.35, 0.15);
    minorGridMaterial.emissive = new Color(0.0, 0.2, 0.1);
    minorGridMaterial.emissiveIntensity = 0.3;
    minorGridMaterial.update();

    this._addGridLines('grid', majorGridBoxes(), gridMaterial);
    this._addGridLines('gridMinor', minorGridBoxes(), minorGridMaterial);
  }

  // One entity at the origin drawing all `boxes` (world space) as one mesh.
  _addGridLines(name, boxes, material) {
    const geometry = buildBoxGeometry(boxes, { skipBottom: true });
    const mesh = new Mesh(this.app.graphicsDevice);
    mesh.setPositions(geometry.positions);
    mesh.setNormals(geometry.normals);
    mesh.setIndices(geometry.indices);
    mesh.update();

    const entity = new Entity(name);
    entity.addComponent('render', {
      meshInstances: [new MeshInstance(mesh, material, entity)],
      ...NO_SHADOW
    });
    this.app.root.addChild(entity);
  }

  createCamera() {
    const camera = new Entity('camera');
    this.cameraComponent = camera.addComponent('camera', {
      clearColor: new Color(0.03, 0.03, 0.04)
    });
    this.cameraNode = camera;
    this.app.root.addChild(camera);
    camera.setPosition(this.cameraOffset.x, this.cameraOffset.y, this.cameraOffset.z);
    camera.lookAt(new Vec3(0, 0, 0));
  }

  createLighting() {
    // Directional light (sun) - primary illumination + shadows for the arena.
    // Shadow casting is a render component setting (on by default), not a
    // material one: only the floor, the player bodies and the obstacle cubes
    // are left in this light's shadow pass, everything else uses NO_SHADOW.
    const quality = this.quality;
    const sun = new Entity('sun');
    sun.addComponent('light', {
      type: 'directional',
      color: new Color(0.9, 0.9, 1.0),
      intensity: .8,
      castShadows: true,
      shadowType: SHADOW_FILTERS[quality.shadowType],
      shadowResolution: quality.shadowResolution,
      shadowDistance: quality.shadowDistance,
      shadowBias: 0.05,
      normalOffsetBias: 0.05
    });
    sun.setEulerAngles(55, 30, 0);
    this.app.root.addChild(sun);

    // The omni lights (players, fireballs) are created later, in physics/.
    applyLightClusterSettings(this.app.scene.lighting);

    // Ambient fill so unlit faces aren't pure black
    this.app.scene.ambientLight = new Color(0.15, 0.16, 0.2);
  }

  updateCamera(dt) {
    const off = this.cameraOffset;
    const target = this.cameraTargetMid;
    const lerpFactor = 1 - Math.exp(-4 * (dt || 0.016));

    // Calculate zoom scale based on player spread
    let zoomScale = 1;
    if (this._playerPositions.length >= 2) {
      const p0 = this._playerPositions[0];
      const p1 = this._playerPositions[1];
      const dist = Math.sqrt(
        (p1.x - p0.x) ** 2 + (p1.z - p0.z) ** 2
      );
      // Scale up when players are far apart
      zoomScale = 1 + Math.max(0, dist - 10) * 0.08;
    }

    const baseY = this.cameraBaseY * zoomScale;
    const baseZ = this.cameraBaseZ * zoomScale;
    const baseX = 0;
    const pos = this.cameraNode.getPosition();
    this.cameraNode.setPosition(
      pos.x + (baseX + target.x * this.cameraFollowFactor - pos.x) * lerpFactor,
      pos.y + (baseY - pos.y) * lerpFactor,
      pos.z + (baseZ + target.z * this.cameraFollowFactor - pos.z) * lerpFactor
    );
    this._applyCameraShake(dt || 0.016);
  }

  // Start (or strengthen) a camera shake. `strength` 1 is a normal hit on the local
  // player; overlapping shakes keep the stronger of the two rather than stacking.
  addCameraShake(strength = 1) {
    if (prefersReducedMotion()) return;
    const s = Math.min(SHAKE_MAX_STRENGTH, strength);
    const remaining = this._shakeStrength * (this._shakeTime / SHAKE_DURATION);
    if (s < remaining) return;
    this._shakeStrength = s;
    this._shakeTime = SHAKE_DURATION;
  }

  _applyCameraShake(dt) {
    if (this._shakeTime <= 0) return;
    this._shakeTime = Math.max(0, this._shakeTime - dt);
    if (this._shakeTime === 0) return;
    // Quadratic decay: punchy at the start, settles without a visible snap.
    const k = this._shakeTime / SHAKE_DURATION;
    const amp = SHAKE_AMPLITUDE * this._shakeStrength * k * k;
    const t = SHAKE_DURATION - this._shakeTime;
    const rest = this._cameraRest.copy(this.cameraNode.getPosition());
    this.cameraNode.setPosition(
      rest.x + Math.sin(t * SHAKE_FREQ_X) * amp,
      rest.y + Math.cos(t * SHAKE_FREQ_Y) * amp,
      rest.z
    );
    this._shakeApplied = true;
  }

  _removeCameraShake() {
    if (!this._shakeApplied) return;
    this._shakeApplied = false;
    this.cameraNode.setPosition(this._cameraRest);
  }

  setPlayerPositions(positions) {
    this._playerPositions = positions;
  }

  createBoundaryWalls() {
    const wallMat = new StandardMaterial();
    wallMat.diffuse = new Color(0.4, 0.4, 0.4);
    wallMat.emissive = new Color(0.3, 0.0, 0.0);
    wallMat.emissiveIntensity = 0.3;
    wallMat.alphaWrite = false;
    wallMat.blendType = BLEND_NORMAL;
    wallMat.opacity = 0.25;
    wallMat.update();

    // 4 boundary walls
    const halfSize = 10;
    const wallThickness = 0.1;
    const wallHeight = 0.6;

    const walls = [
      { pos: [0, -0.2, -halfSize], scale: [20 + wallThickness * 2, wallHeight, wallThickness] },
      { pos: [0, -0.2, halfSize], scale: [20 + wallThickness * 2, wallHeight, wallThickness] },
      { pos: [-halfSize, -0.2, 0], scale: [wallThickness, wallHeight, 20 + wallThickness * 2] },
      { pos: [halfSize, -0.2, 0], scale: [wallThickness, wallHeight, 20 + wallThickness * 2] }
    ];

    walls.forEach((w, i) => {
      const wall = new Entity('wall' + i);
      wall.addComponent('render', { type: 'box', material: wallMat, ...NO_SHADOW });
      wall.setLocalScale(...w.scale);
      wall.setPosition(...w.pos);
      this.app.root.addChild(wall);
    });
  }

  // Static blocking cubes, driven by the obstacle grid received from the
  // server in ROOM_CREATED (parsed from the server's PNG map file). Each
  // `true` cell in the row-major grid becomes a 1x1 blocking cube, using
  // the same half-integer tile-center formula as the server's
  // BuildObstaclesFromGrid() in server/internal/config/map.go:
  //   x = col - width/2 + 0.5, z = row - height/2 + 0.5
  // All cubes are built into one mesh on one entity (obstacle-mesh.js), so
  // the map costs one draw call per pass however many tiles it has.
  // Safe to call more than once (e.g. on reconnect): a changed map replaces
  // the previous cubes, an unchanged one is a no-op.
  createObstacles(grid, width, height) {
    // ROOM_CREATED arrives again whenever the room changes (an opponent
    // joins, a reconnect), but the map only changes when the server restarts,
    // so the usual case is "same map": keep the cubes that are already there.
    if (sameObstacleMap(grid, width, height, this.obstacleGrid, this.obstacleGridWidth, this.obstacleGridHeight)) return;
    this.obstacleGrid = grid;
    this.obstacleGridWidth = width;
    this.obstacleGridHeight = height;

    // Destroying the entity destroys its mesh instance, which frees the mesh
    // (vertex and index buffer) as its last user.
    if (this.obstacleEntity) {
      this.obstacleEntity.destroy();
      this.obstacleEntity = null;
    }

    // Cubes are 1 unit high and stand on the floor plane (y = -0.5), so
    // their centres are at y = 0. The vertices are in world space and the
    // entity stays at the origin.
    const geometry = buildObstacleGeometry(grid, width, height, 0, 1);
    if (!geometry) return;

    // Created once and shared across reconnects.
    if (!this.obstacleMaterial) {
      const obstacleMat = new StandardMaterial();
      obstacleMat.diffuse = new Color(0.35, 0.35, 0.38);
      obstacleMat.roughness = 0.85;
      obstacleMat.metalness = 0.05;
      obstacleMat.update();
      this.obstacleMaterial = obstacleMat;
    }

    const mesh = new Mesh(this.app.graphicsDevice);
    mesh.setPositions(geometry.positions);
    mesh.setNormals(geometry.normals);
    mesh.setIndices(geometry.indices);
    mesh.update(); // triangles, and computes the bounding box used for culling

    const entity = new Entity('obstacles');
    // Casts and receives shadows by default, like the separate cubes did.
    entity.addComponent('render', {
      meshInstances: [new MeshInstance(mesh, this.obstacleMaterial, entity)]
    });
    this.app.root.addChild(entity);
    this.obstacleEntity = entity;
  }

  // Re-applies a quality preset's shadow settings to the sun: the scene is
  // built with the URL-default preset before the pre-join modal picks one, and
  // the post-processing that follows it is rebuilt when the app starts.
  applyQuality(quality) {
    this.quality = quality;
    const sun = this.app.root.findByName('sun');
    const light = sun && sun.light;
    if (light) {
      light.shadowResolution = quality.shadowResolution;
      light.shadowType = SHADOW_FILTERS[quality.shadowType];
      light.shadowDistance = quality.shadowDistance;
    }
  }

  applyPostProcessing() {
    const quality = this.quality;
    this.cameraFrame = new CameraFrame(this.app, this.cameraComponent);
    this.cameraFrame.rendering.toneMapping = TONEMAP_ACES;
    this.cameraFrame.bloom.intensity = quality.bloom ? BLOOM_INTENSITY : 0;
    this.cameraFrame.taa.enabled = quality.taa;
    this.cameraFrame.taa.jitter = 1;
    if (!quality.bloom) {
      // Without the bloom pass the picture would be much darker, not just
      // less glowy (bloom-brightness.js). The compose pass multiplies the
      // scene by the factor bloom would have given a large even area instead:
      // one multiply per pixel in place of the whole bloom chain.
      this.cameraFrame.grading.enabled = true;
      this.cameraFrame.grading.brightness = this._bloomlessBrightness();
      // The factor depends on the render size, like the bloom chain itself.
      this.app.graphicsDevice.on('resizecanvas', this._onResizeBloomless, this);
    }
    this.cameraFrame.update();
  }

  // Brightness that stands in for the bloom pass on a preset without it: what
  // the default preset's bloom adds to an even area in a window of this size.
  _bloomlessBrightness() {
    const device = this.app.graphicsDevice;
    const scale = referenceSizeScale(
      this.pixelRatioCap,
      QUALITY_PRESETS[DEFAULT_QUALITY].maxPixelRatio,
      globalThis.devicePixelRatio
    );
    return bloomGain(BLOOM_INTENSITY, device.width * scale, device.height * scale);
  }

  // For a change of the pixel ratio cap that left the canvas size as it was
  // (no 'resizecanvas' event). Does nothing on a preset with bloom.
  refreshBloomlessBrightness() {
    if (this.cameraFrame && !this.quality.bloom) this._onResizeBloomless();
  }

  _onResizeBloomless() {
    const brightness = this._bloomlessBrightness();
    if (brightness === this.cameraFrame.grading.brightness) return;
    this.cameraFrame.grading.brightness = brightness;
    this.cameraFrame.update();
  }
}
