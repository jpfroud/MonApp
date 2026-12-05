export const stickySketchLimits = Object.freeze({ coordinate: 1000, strokes: 12, pointsPerStroke: 96, points: 256 });

export function normalizeStickySketch(input) {
  if (!Array.isArray(input) || !input.length || input.length > stickySketchLimits.strokes) {
    throw new TypeError('Le nombre de traits du croquis est invalide.');
  }
  let total = 0;
  return Array.from(input, stroke => {
    if (!Array.isArray(stroke) || !stroke.length || stroke.length > stickySketchLimits.pointsPerStroke) {
      throw new TypeError('Le nombre de points dans un trait est invalide.');
    }
    total += stroke.length;
    if (total > stickySketchLimits.points) throw new TypeError('Le croquis contient trop de points.');
    return Array.from(stroke, point => {
      if (!Array.isArray(point) || point.length !== 2 || !validCoordinate(point[0]) || !validCoordinate(point[1])) {
        throw new TypeError('Un point se trouve hors de la surface du croquis.');
      }
      return [point[0], point[1]];
    });
  });
}

function validCoordinate(value) {
  return Number.isInteger(value) && value >= 0 && value <= stickySketchLimits.coordinate;
}
