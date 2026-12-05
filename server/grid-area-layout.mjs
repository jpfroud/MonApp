const padding = 20;
const gap = 24;
const minimumWidth = 128;
const minimumHeight = 80;
export const gridAreaLimit = 199;

export function layoutGridArea(frame, notes) {
  const cellWidth = Math.max(1, ...notes.map(note => note.w));
  const w = Math.max(minimumWidth, frame.w, cellWidth + 2 * padding);
  const columns = Math.max(1, Math.floor((w - 2 * padding + gap) / (cellWidth + gap)));
  const placements = [];
  let y = frame.y + padding;
  for (let offset = 0; offset < notes.length; offset += columns) {
    const row = notes.slice(offset, offset + columns);
    row.forEach(({ id }, column) => placements.push({ id, x: frame.x + padding + column * (cellWidth + gap), y }));
    y += Math.max(0, ...row.map(note => note.h)) + gap;
  }
  const h = Math.max(minimumHeight, notes.length ? y - frame.y - gap + padding : minimumHeight);
  return { w, h, placements };
}
