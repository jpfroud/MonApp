import type { ReactNode } from 'react';
import { LinkedText } from '../links/ObjectLinks';
import { boldMark, instructionBlocks, italicMark, underlineMark, type InstructionContent, type InstructionPiece } from './instruction-text';

function Piece({ text, style }: InstructionPiece) {
  let shown: ReactNode = text;
  if (style & underlineMark) shown = <u>{shown}</u>;
  if (style & italicMark) shown = <em>{shown}</em>;
  if (style & boldMark) shown = <strong>{shown}</strong>;
  return shown;
}

/** Les adresses se cherchent dans la ligne entière : coupées par un style, elles mèneraient ailleurs ou montreraient un lien secret. */
function Line({ pieces }: { pieces: readonly InstructionPiece[] }) {
  const draw = (from: number, to: number) => {
    let at = 0;
    return pieces.map(({ text, style }, index) => {
      const start = at;
      at += text.length;
      const shown = text.slice(Math.max(0, from - start), Math.max(0, to - start));
      return shown && <Piece key={index} text={shown} style={style}/>;
    });
  };
  return <LinkedText text={pieces.map(({ text }) => text).join('')} draw={draw}/>;
}

/** Consigne telle que son auteur l’a mise en forme, adresses web comprises. */
export default function InstructionText({ content }: { content: InstructionContent }) {
  return instructionBlocks(content).map(({ kind, start, lines }, index) => {
    if (kind === 'text') return <p key={index}>{lines.map((pieces, line) => <span key={line}>{line > 0 && '\n'}<Line pieces={pieces}/></span>)}</p>;
    const items = lines.map((pieces, line) => <li key={line}><Line pieces={pieces}/></li>);
    return kind === 'bullets' ? <ul key={index}>{items}</ul> : <ol key={index} start={start}>{items}</ol>;
  });
}
