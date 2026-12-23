const pasteLimit = 256 * 1024;
export const pasteWarning = 100 * 1024;

export const kilobytes = (bytes: number) => Math.ceil(bytes / 1024).toLocaleString('fr-FR');

/** Poids d’un texte collé ; au-delà de la limite, refusé avant toute autre lecture. */
export function pasteSize(text: string) {
  const size = text.length > pasteLimit ? text.length : new TextEncoder().encode(text).byteLength;
  if (size > pasteLimit) {
    throw new Error(`Ce collage pèse ${kilobytes(size)} Ko. Canevif en accepte 256 à la fois : collez-le en plusieurs parties.`);
  }
  return size;
}
