/**
 * Surface qui sert seulement à mesurer du texte. Chromium y garde chaque texte mesuré, et ne vide ce cache que pour une surface affichée :
 * gardée toute une séance, elle retient des centaines de mégaoctets et fige la page à chaque ramassage de mémoire. Elle est donc remplacée
 * après `usesBeforeRenewal` demandes. Appeler au début de chaque mise en page, puis choisir la police : le réglage précédent n’est pas gardé.
 */
export const usesBeforeRenewal = 500;

export function createTextMeasure() {
  let context: CanvasRenderingContext2D | null = null;
  let uses = 0;
  return () => {
    if (typeof document === 'undefined') return null;
    if (!context || ++uses >= usesBeforeRenewal) {
      context = document.createElement('canvas').getContext('2d');
      uses = 0;
    }
    return context;
  };
}
