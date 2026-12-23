import { stillImage } from './images/gif.ts';

const reserve = 64;

/**
 * Images du tableau prêtes à dessiner, la dernière montrée en dernier. Quand la réserve est pleine, les plus anciennes
 * partent, mais jamais celles des deux derniers dessins : une image visible retirée se rechargerait, donc se redessinerait, sans fin.
 */
export function createCanvasImages() {
  const images = new Map<string, { picture: HTMLImageElement; shown: number }>();
  let drawing = 0;
  return {
    startDrawing() { drawing += 1; },
    get(url: string, loaded: () => void) {
      const known = images.get(url);
      if (known) {
        known.shown = drawing;
        images.delete(url);
        images.set(url, known);
        return known.picture;
      }
      for (const [other, { shown }] of images) {
        if (images.size < reserve || shown >= drawing - 1) break;
        images.delete(other);
      }
      const picture = new Image();
      picture.referrerPolicy = 'no-referrer';
      picture.onload = loaded;
      images.set(url, { picture, shown: drawing });
      // Un GIF bouge à côté du canevas, qui n’en garde que la première image.
      picture.src = stillImage(url);
      return picture;
    },
  };
}
