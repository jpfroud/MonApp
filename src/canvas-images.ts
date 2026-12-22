const reserve = 64;

/**
 * Images du tableau prêtes à dessiner. Au-delà de la réserve, seules partent celles que les deux derniers dessins n’ont
 * pas montrées : retirer une image visible la ferait recharger, donc redessiner, sans fin.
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
        return known.picture;
      }
      if (images.size >= reserve) {
        for (const [other, { shown }] of images) if (shown < drawing - 1) images.delete(other);
      }
      const picture = new Image();
      picture.referrerPolicy = 'no-referrer';
      picture.onload = loaded;
      images.set(url, { picture, shown: drawing });
      picture.src = url;
      return picture;
    },
  };
}
