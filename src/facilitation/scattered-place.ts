import { places } from '../canvas-bounds.ts';
import type { BoardObject, CameraCommand, Point } from '../model';

type Rectangle = NonNullable<CameraCommand['bounds']>;
const margin = 400;
const tries = 40;

const touches = (a: Rectangle, b: Rectangle) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

/**
 * Place au hasard pour un texte commencé avant une manche sans auteurs. Le serveur a déjà dit à tous qui écrivait dans l’objet commun :
 * rester à sa place, ou à une distance connue, signerait le texte. Le tirage ne dépend donc jamais de cet objet, seulement du contenu partagé.
 * `limits` : zone de travail ou canevas borné, dont on ne sort pas.
 */
export function scatteredPlace({ w, h }: { w: number; h: number }, objects: readonly BoardObject[], limits?: Rectangle, random = Math.random): Point {
  let [left, top, right, bottom] = [0, 0, 0, 0];
  const visible = objects.filter(object => object.opacity !== 0);
  const shown = places(visible);
  if (shown.length) [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const place of shown) {
    left = Math.min(left, place.x);
    top = Math.min(top, place.y);
    right = Math.max(right, place.x + place.w);
    bottom = Math.max(bottom, place.y + place.h);
  }
  const area = limits ?? { x: left - margin - w, y: top - margin - h, w: right - left + 2 * (margin + w), h: bottom - top + 2 * (margin + h) };
  const draw = () => ({ x: Math.round(area.x + random() * Math.max(0, area.w - w)), y: Math.round(area.y + random() * Math.max(0, area.h - h)) });
  // Une zone porte ce qu’on pose sur elle ; tout autre objet serait couvert.
  const solid = shown.filter((_, index) => visible[index].type !== 'frame');
  let place = draw();
  for (let count = 1; count < tries && solid.some(other => touches({ ...place, w, h }, other)); count++) place = draw();
  return place;
}
