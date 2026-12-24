const side = 144;

function pixelsOf(image: CanvasImageSource) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = side;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('Canevas indisponible.'); // hors traduction : jamais affiché.
  context.drawImage(image, 0, 0, side, side);
  return context.getImageData(0, 0, side, side).data;
}

/** Part des pixels nettement différents entre deux images de même taille, opacité comprise. */
export function difference(first: Uint8ClampedArray, second: Uint8ClampedArray) {
  let different = 0;
  for (let index = 0; index < first.length; index += 4) {
    const a = first[index + 3], b = second[index + 3];
    let gap = Math.abs(a - b);
    for (let channel = 0; channel < 3; channel++) gap = Math.max(gap, Math.abs(first[index + channel] * a - second[index + channel] * b) / 255);
    if (gap > 48) different++;
  }
  return different / (first.length / 4);
}

/** Vrai si l’image du tableau montre bien ce dessin. Les bords varient, sur 1,5 % des pixels au plus, d’un navigateur à l’autre ; une image retouchée garde ses pixels. */
export async function sameEmoji(url: string, drawing: HTMLImageElement) {
  const image = new Image();
  image.src = url;
  // Une image illisible n’est pas un émoji : l’attente ne changera rien.
  try { await image.decode(); } catch { return false; }
  return image.naturalWidth === side && image.naturalHeight === side && difference(pixelsOf(image), pixelsOf(drawing)) < 0.03;
}
