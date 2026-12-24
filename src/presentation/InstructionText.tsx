import type { ReactNode } from 'react';
import { LinkedText } from '../links/ObjectLinks';
import { boldMark, instructionBlocks, italicMark, underlineMark, type InstructionContent, type InstructionPiece } from './instruction-text';

function Piece({ text, style }: InstructionPiece) {
  let shown: ReactNode = <LinkedText text={text}/>;
  if (style & underlineMark) shown = <u>{shown}</u>;
  if (style & italicMark) shown = <em>{shown}</em>;
  if (style & boldMark) shown = <strong>{shown}</strong>;
  return shown;
}

const Line = ({ pieces }: { pieces: readonly InstructionPiece[] }) => pieces.map((piece, index) => <Piece key={index} {...piece}/>);

/** Consigne telle que son auteur l’a mise en forme, adresses web comprises. */
export default function InstructionText({ content }: { content: InstructionContent }) {
  return instructionBlocks(content).map(({ kind, start, lines }, index) => {
    if (kind === 'text') return <p key={index}>{lines.map((pieces, line) => <span key={line}>{line > 0 && '\n'}<Line pieces={pieces}/></span>)}</p>;
    const items = lines.map((pieces, line) => <li key={line}><Line pieces={pieces}/></li>);
    return kind === 'bullets' ? <ul key={index}>{items}</ul> : <ol key={index} start={start}>{items}</ol>;
  });
}
