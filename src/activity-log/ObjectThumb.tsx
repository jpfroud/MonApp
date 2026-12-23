import type { BoardObject } from '../model';
import { objectKind } from '../object-kinds';

const colorPattern = /^#[\da-f]{3,8}$/i;
const safe = (color: string | undefined, fallback: string) => color && colorPattern.test(color) ? color : fallback;
const ink = '#5d7183';

/** Dessin réduit d’un objet : sa famille, sa forme et sa couleur, jamais son texte. */
export default function ObjectThumb({ object }: { object: BoardObject }) {
  return <svg className="object-thumb" data-kind={objectKind(object)} width="36" height="30" viewBox="0 0 36 30" aria-hidden="true" fill="none" stroke={ink} strokeWidth="1.4"
    strokeLinecap="round" strokeLinejoin="round">{drawing(object)}</svg>;
}

function drawing(object: BoardObject) {
  const lines = <path d="M11 11h14M11 15h14M11 19h8"/>;
  switch (objectKind(object)) {
    case 'sticky': return <><rect x="7" y="4" width="22" height="22" rx="2" fill={safe(object.color ?? object.fill, '#fff1a5')} stroke="#0000001f"/>{lines}</>;
    case 'text': return <path d="M10 9V7h16v2M18 7v16m-3 0h6"/>;
    case 'shape': return shape(object);
    case 'connector': return <path d="M6 23 28 8m-7-1 7 1-2 7" stroke={safe(object.stroke ?? object.color, ink)} strokeWidth="1.8"/>;
    case 'mindMap': return <><rect x="4" y="11" width="11" height="8" rx="4" fill={safe(object.fill, '#dfebfd')}/><path d="M15 15h4m0 0c3 0 2-7 5-7h6m-11 7c3 0 2 7 5 7h6"/></>;
    case 'frame': return <><path d="M5 5h10"/><rect x="5" y="8" width="26" height="18" rx="2" fill={safe(object.fill, '#ffffff')}/></>;
    case 'table': return <><rect x="5" y="6" width="26" height="18" rx="2" fill="#fff"/><path d="M5 12h26M5 18h26M14 6v18m9-18v18"/></>;
    case 'image': return <><rect x="5" y="5" width="26" height="20" rx="2" fill="#eef3f8"/><circle cx="12" cy="11" r="2"/><path d="m5 22 8-7 5 4 6-6 7 7"/></>;
    case 'pen': return <path d="M5 21c5-14 9-14 9-6s4 8 7 0 7-6 10-1" stroke={safe(object.stroke ?? object.color, ink)} strokeWidth="2"/>;
    case 'card': return <><rect x="5" y="6" width="26" height="18" rx="3" fill={safe(object.fill, '#ffffff')}/><path d="M9 12h12M9 17h7"/></>;
    default: return <><path d="M10 4h11l6 6v16H10z" fill="#fff"/><path d="M21 4v6h6M14 16h9m-9 4h6"/></>;
  }
}

function shape({ type, shape: kind, fill, stroke }: BoardObject) {
  const paint = { fill: safe(fill, '#ffffff'), stroke: safe(stroke, ink) };
  if (type === 'ellipse' || kind === 'ellipse') return <ellipse cx="18" cy="15" rx="13" ry="10" {...paint}/>;
  if (kind === 'triangle') return <path d="M18 4 30 26H6z" {...paint}/>;
  if (kind === 'diamond') return <path d="m18 3 13 12-13 12L5 15z" {...paint}/>;
  if (kind === 'star') return <path d="m18 3 3.6 7.6 8.4 1-6.2 5.7 1.7 8.2-7.5-4.1-7.5 4.1 1.7-8.2L6 11.6l8.4-1z" {...paint}/>;
  if (kind === 'hexagon') return <path d="M11 4h14l6 11-6 11H11L5 15z" {...paint}/>;
  return <rect x="5" y="6" width="26" height="18" rx={kind === 'rounded-rectangle' ? 6 : 1.5} {...paint}/>;
}
