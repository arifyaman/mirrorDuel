// Render component options for cosmetic entities: glows, see-through shapes
// and floating bars. A render component casts shadows by default and the
// sun's shadow pass does not skip blended materials, so without this a glow
// would darken the floor under it. Turning it off also keeps the entity out
// of the shadow pass altogether. Solid things (player body, obstacles) do
// not use this and keep their shadow.
export const NO_SHADOW = Object.freeze({ castShadows: false });
