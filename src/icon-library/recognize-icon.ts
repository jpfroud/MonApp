import { unzlibSync } from 'fflate';
import type { IconCrop } from '../../server/icons/color.mjs';
import { cropRows, iconRows } from '../../server/icons/drawing.mjs';
import { croppedIconPixels, iconDrawing } from '../../server/icons/png.mjs';
import { drawingFingerprint, firstIcons } from './first-icons.ts';

const named = /^[^]{31}tEXtIcon\0([a-z\d-]{1,60})[^]{8}IDAT/u;

/** Identifiant d’une icône posée, d’après ce qui suit la palette de son image : celui qu’elle porte, ou l’empreinte d’une des 81 premières. */
export const recognizeIcon = (data: string) => firstIcons.get(drawingFingerprint(data)) ?? named.exec(atob(data))?.[1];

/** Vrai si l’image montre bien ce tracé. Une image retouchée garde ainsi ses propres pixels. */
export function sameDrawing(data: string, id: string, path: string) {
  // Les 81 premières viennent d’un navigateur : leur empreinte porte déjà sur tous leurs octets.
  if (firstIcons.get(drawingFingerprint(data)) === id) return true;
  const start = named.exec(atob(data));
  if (start?.[1] !== id) return false;
  const pixels = Uint8Array.from(atob(data), letter => letter.charCodeAt(0)).subarray(start[0].length, -16);
  if (iconDrawing(id, pixels) !== data) return false;
  return shows(pixels, iconRows(path));
}

/** La même vérification pour une icône recadrée : l’image ne montre que cette partie du tracé. */
export function sameCroppedDrawing(data: string, crop: IconCrop & { id: string }, path: string) {
  const pixels = croppedIconPixels(data, crop);
  if (!pixels) return false;
  const rows = cropRows(iconRows(path), crop);
  return shows(pixels, rows);
}

function shows(pixels: Uint8Array, rows: Uint8Array) {
  try {
    // Un octet de trop suffit à refuser une image piégée, sans la décompresser en entier.
    const shown = unzlibSync(pixels, { out: new Uint8Array(rows.length + 1) });
    return shown.length === rows.length && shown.every((byte, index) => byte === rows[index]);
  } catch { return false; }
}
