export const boardRichTextFontFamilies = {
  sans: 'Canevif Noto Sans', // hors traduction : police
  serif: 'Canevif Noto Serif', // hors traduction : police
  mono: 'Canevif Noto Sans Mono', // hors traduction : police
} as const;

export type BoardRichTextFontFamily = keyof typeof boardRichTextFontFamilies;

const fallbacks = { sans: 'sans-serif', serif: 'serif', mono: 'monospace' } as const;

export function boardRichTextFontFamily(family: unknown): string {
  const key = family === 'serif' || family === 'mono' ? family : 'sans';
  return `"${boardRichTextFontFamilies[key]}", ${fallbacks[key]}`;
}

export async function loadBoardRichTextFont(family: BoardRichTextFontFamily, { bold = false, italic = false } = {}): Promise<boolean> {
  if (typeof document === 'undefined' || !document.fonts) return false;
  // Mono has only an upright face. The browser can synthesize its slant once loaded.
  const style = italic && family !== 'mono' ? 'italic' : 'normal';
  try {
    const faces = await document.fonts.load(`${style} ${bold ? 700 : 400} 16px ${boardRichTextFontFamily(family)}`, 'AaÉœ'); // hors traduction : mesure de la police
    return faces.some(face => face.status === 'loaded' && face.family.replace(/^['"]|['"]$/g, '') === boardRichTextFontFamilies[family]);
  } catch {
    return false;
  }
}
