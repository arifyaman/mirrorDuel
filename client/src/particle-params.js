import { Color } from 'playcanvas';

// The pooled particles (trail puffs, sparks, dash ghosts) of one kind share a
// single StandardMaterial, and everything that differs per particle (colour,
// opacity, glow strength) is written as a mesh instance parameter instead.
// A mesh instance parameter overrides the material's uniform of the same name
// for that one draw, so the shader and the values it sees are the same as with
// a material per particle, without a material.update() per particle per frame.
//
// Every particle of a shared material must set all four parameters: an
// overridden uniform keeps its value for the following draws of that material.

// Uniform names of the engine's standard material (StandardMaterial.updateUniforms).
export const PARAM_DIFFUSE = 'material_diffuse';
export const PARAM_EMISSIVE = 'material_emissive';
export const PARAM_EMISSIVE_INTENSITY = 'material_emissiveIntensity';
export const PARAM_OPACITY = 'material_opacity';

const scratch = new Color();

// The value the standard material uploads for a colour property: the colour in
// linear space as three floats. Build these once per palette colour and share
// them; the parameters only keep a reference.
export function colorUniform(rgb) {
  scratch.set(rgb[0], rgb[1], rgb[2]);
  scratch.linear();
  return new Float32Array([scratch.r, scratch.g, scratch.b]);
}

// Sets the two colours of a particle. `diffuse` and `emissive` are colorUniform() values.
export function setParticleColors(meshInstance, diffuse, emissive) {
  meshInstance.setParameter(PARAM_DIFFUSE, diffuse);
  meshInstance.setParameter(PARAM_EMISSIVE, emissive);
}

// Sets the two values a particle's fade animates. Allocation free once the
// parameters exist: the engine keeps the parameter record and swaps the number.
export function setParticleFade(meshInstance, opacity, emissiveIntensity) {
  meshInstance.setParameter(PARAM_OPACITY, opacity);
  meshInstance.setParameter(PARAM_EMISSIVE_INTENSITY, emissiveIntensity);
}
