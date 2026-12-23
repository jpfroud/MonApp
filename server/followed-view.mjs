import { coordinate, invalid } from './validation.mjs';

const screenLimit = 20_000;

/** Vue annoncée aux personnes qui suivent. La taille de l’écran, facultative, leur permet de montrer le même cadre ; rien n’est enregistré. */
export function followedView({ x, y, zoom, width, height }) {
  const scale = coordinate(zoom, 4);
  if (scale < 0.0001) throw invalid('Zoom de suivi invalide.');
  const view = { x: coordinate(x), y: coordinate(y), zoom: scale };
  if (width === undefined && height === undefined) return view;
  if (coordinate(width, screenLimit) < 1 || coordinate(height, screenLimit) < 1) throw invalid('Taille d’écran invalide.');
  return { ...view, width, height };
}
