// Compares two obstacle maps as the scene sees them.
//
// A map is a row-major boolean grid plus its width and height. A missing
// grid or a zero size all mean the same thing to the scene - an empty arena -
// so any two of those are equal to each other.

function isEmptyMap(grid, width, height) {
  return !grid || !width || !height;
}

export function sameObstacleMap(gridA, widthA, heightA, gridB, widthB, heightB) {
  const emptyA = isEmptyMap(gridA, widthA, heightA);
  const emptyB = isEmptyMap(gridB, widthB, heightB);
  if (emptyA || emptyB) return emptyA && emptyB;

  if (widthA !== widthB || heightA !== heightB) return false;

  const cells = widthA * heightA;
  for (let i = 0; i < cells; i++) {
    // Truthiness, not identity: the scene only asks "is this tile blocking".
    if (!gridA[i] !== !gridB[i]) return false;
  }
  return true;
}
