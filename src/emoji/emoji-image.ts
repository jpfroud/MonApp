const emojiFonts = '"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';

/** Image PNG de l’emoji : tous les participants voient le même dessin, quel que soit leur système. */
export function emojiImage(emoji: string) {
  const side = 144;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = side;
  const context = canvas.getContext('2d');
  if (!context) return;
  context.font = `${Math.round(side * 0.8)}px ${emojiFonts}`;
  context.textAlign = 'center';
  context.textBaseline = 'alphabetic';
  const { actualBoundingBoxAscent: ascent, actualBoundingBoxDescent: descent } = context.measureText(emoji);
  context.fillText(emoji, side / 2, (side + ascent - descent) / 2);
  return canvas.toDataURL('image/png');
}
