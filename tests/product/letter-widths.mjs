/**
 * Largeur de chaque lettre, en centièmes de la taille du texte : la plus grande entre Inter et DejaVu Sans, maigre ou gras.
 * Un texte qui tient avec ces largeurs tient aussi avec les polices plus étroites des postes. Mesuré dans Chromium le 24 décembre 2026.
 */
const groups = { 20: ' ', 34: "'ijlîï", 35: '\u00a0\u202f', 37: 'I|', 38: ',.’‘·', 39: '/\\', 40: ':;', 44: 'f', 46: '!()[]', 47: '-', 48: 't', 49: 'r', 50: '`', 55: '"', 56: '*_–',
  58: 'Jz', 59: 'cç', 60: 's', 61: '?', 64: 'L', 65: 'vxy', 66: '“”«»', 67: 'akàâ', 68: 'EFTeéèêëÉÈÊ', 69: 'oô', 70: '0123456789$', 71: 'hnu{}ùûü', 72: 'Sbdgpq', 73: 'PYZ', 74: 'CÇ',
  76: 'B', 77: 'AKRVXÀ', 81: 'U', 82: 'G', 83: 'D', 84: '#+<=>HN^~×', 85: 'OQ', 87: '&', 88: '✓', 92: 'w', 100: 'M…—→←', 102: '%@', 104: 'm', 105: 'æ', 109: 'œ', 110: 'W', 117: 'Œ' };
const widths = new Map(Object.entries(groups).flatMap(([width, letters]) => [...letters].map(letter => [letter, Number(width) / 100])));

export const textWidth = (text, size) => [...text].reduce((total, letter) => total + (widths.get(letter) ?? 1), 0) * size;

/** Les calculs de mise en page de l’application, sans navigateur : une surface de mesure qui emploie ces largeurs. */
export function installTextMeasure() {
  globalThis.document ??= { createElement: () => ({ getContext: () => ({ font: '16px sans-serif',
    measureText(text) { return { width: textWidth(text, Number(/([\d.]+)px/u.exec(this.font)?.[1] ?? 16)) }; } }) }) };
}
