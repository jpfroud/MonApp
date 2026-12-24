/** Passage mis en forme : début, fin, puis la somme de gras (1), italique (2) et souligné (4). */
export type InstructionMark = readonly [start: number, end: number, style: number];
export type InstructionContent = { text: string; marks: readonly InstructionMark[] };
export const instructionLimit = 2000;
export const boldMark = 1, italicMark = 2, underlineMark = 4;

export type InstructionPiece = { text: string; style: number };
/** Lignes de texte à la suite, ou liste. `start` : premier numéro d’une liste numérotée. */
export type InstructionBlock = { kind: 'text' | 'bullets' | 'numbers'; start: number; lines: InstructionPiece[][] };

// Les listes s’écrivent dans le texte : une version antérieure les lit telles quelles.
const listed = /^(?:(•)|([1-9]\d{0,2})\.)(?: |$)/u;

function piecesOf(text: string, marks: readonly InstructionMark[], from: number, to: number): InstructionPiece[] {
  const pieces: InstructionPiece[] = [];
  let at = from;
  for (const [start, end, style] of marks) {
    if (end <= at || start >= to) continue;
    const first = Math.max(start, at), last = Math.min(end, to);
    if (first > at) pieces.push({ text: text.slice(at, first), style: 0 });
    pieces.push({ text: text.slice(first, last), style });
    at = last;
  }
  if (at < to) pieces.push({ text: text.slice(at, to), style: 0 });
  return pieces;
}

export function instructionBlocks({ text, marks }: InstructionContent): InstructionBlock[] {
  const blocks: InstructionBlock[] = [];
  let offset = 0;
  for (const line of text.split('\n')) {
    const [prefix = '', bullet, number] = listed.exec(line) ?? [];
    const kind = bullet ? 'bullets' : number ? 'numbers' : 'text';
    const pieces = piecesOf(text, marks, offset + prefix.length, offset + line.length);
    const last = blocks.at(-1);
    if (last?.kind === kind && (kind !== 'numbers' || last.start + last.lines.length === Number(number))) last.lines.push(pieces);
    else blocks.push({ kind, start: Number(number ?? 1), lines: [pieces] });
    offset += line.length + 1;
  }
  return blocks;
}

/** Texte et passages d’une suite de lignes, sans blancs autour : le serveur garde la consigne telle quelle. */
export function instructionContent(lines: readonly { prefix: string; pieces: readonly InstructionPiece[] }[]): InstructionContent {
  let text = '';
  const marks: [number, number, number][] = [];
  lines.forEach(({ prefix, pieces }, index) => {
    text += (index ? '\n' : '') + prefix;
    for (const piece of pieces) {
      const start = text.length;
      text += piece.text;
      if (!piece.style || !piece.text) continue;
      const last = marks.at(-1);
      if (last?.[1] === start && last[2] === piece.style) last[1] = text.length;
      else marks.push([start, text.length, piece.style]);
    }
  });
  const cut = text.length - text.trimStart().length;
  const kept = text.trim();
  return { text: kept, marks: marks.flatMap(([start, end, style]) => {
    const first = Math.max(0, start - cut), last = Math.min(kept.length, end - cut);
    return last > first ? [[first, last, style] as const] : [];
  }) };
}

export const sameInstruction = (one: InstructionContent, other: InstructionContent) =>
  one.text === other.text && JSON.stringify(one.marks) === JSON.stringify(other.marks);
