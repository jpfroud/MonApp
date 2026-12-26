/**
 * Encode une surface en image. Chromium n’encode le JPEG et le PNG que lorsque la page est au repos. Après un clic, il ne voit
 * plus ce repos tant que rien ne s’affiche, et chaque image attend au moins une seconde. Demander des images à l’écran pendant
 * l’encodage le lui rend.
 */
export function encodeCanvas(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob | null> {
  return new Promise(resolve => {
    let encoding = true;
    canvas.toBlob(blob => {
      encoding = false;
      resolve(blob);
    }, type, quality);
    const nextFrame = () => {
      if (encoding) requestAnimationFrame(nextFrame);
    };
    nextFrame();
  });
}
