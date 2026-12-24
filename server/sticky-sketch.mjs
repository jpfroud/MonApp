import { spokenError } from './phrase.mjs';

export const stickySketchLimits = Object.freeze({ coordinate: 1000, strokes: 12, pointsPerStroke: 96, points: 256 });

export function normalizeStickySketch(input) {
  if (!Array.isArray(input) || !input.length || input.length > stickySketchLimits.strokes) {
    throw spokenError('Le nombre de traits du croquis est invalide.', TypeError);
  }
  let total = 0;
  return Array.from(input, stroke => {
    if (!Array.isArray(stroke) || !stroke.length || stroke.length > stickySketchLimits.pointsPerStroke) {
      throw spokenError('Le nombre de points dans un trait est invalide.', TypeError);
    }
    total += stroke.length;
    if (total > stickySketchLimits.points) throw spokenError('Le croquis contient trop de points.', TypeError);
    return Array.from(stroke, point => {
      if (!Array.isArray(point) || point.length !== 2 || !validCoordinate(point[0]) || !validCoordinate(point[1])) {
        throw spokenError('Un point se trouve hors de la surface du croquis.', TypeError);
      }
      return [point[0], point[1]];
    });
  });
}

function validCoordinate(value) {
  return Number.isInteger(value) && value >= 0 && value <= stickySketchLimits.coordinate;
}
