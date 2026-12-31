/** Trois dessins originaux, sans mot ni logo : ils accompagnent les étapes, que le texte dit en entier. */
const note = (x: number, y: number, fill: string, size = 20) => <rect x={x} y={y} width={size} height={size} rx="2" fill={fill}/>;

export function ExportDrawing() {
  return <svg viewBox="0 0 160 96" aria-hidden="true" focusable="false">
    <rect x="8" y="8" width="144" height="80" rx="8" fill="#fff" stroke="#b9c6cf" strokeWidth="2"/>
    <path d="M8 26h144" stroke="#b9c6cf" strokeWidth="2"/>
    <rect x="18" y="14" width="44" height="6" rx="3" fill="#51606e"/><path d="m68 15 4 4 4-4" fill="none" stroke="#14746f" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"/>
    <circle cx="72" cy="17" r="9" fill="none" stroke="#14746f" strokeWidth="2"/>
    <rect x="58" y="32" width="66" height="44" rx="5" fill="#f3f8f8" stroke="#14746f" strokeWidth="1.5"/>
    <rect x="66" y="40" width="34" height="5" rx="2.5" fill="#b9c6cf"/><rect x="66" y="51" width="42" height="5" rx="2.5" fill="#b9c6cf"/>
    <rect x="62" y="60" width="58" height="12" rx="4" fill="#d5ecea"/><path d="M71 63v6m-3-3 3 3 3-3" fill="none" stroke="#14746f" strokeWidth="1.8" strokeLinecap="round"/><rect x="80" y="63.5" width="32" height="5" rx="2.5" fill="#14746f"/>
    {note(20, 36, '#ffe27a')}{note(20, 60, '#ffb9c9')}
  </svg>;
}
export function DropDrawing() {
  return <svg viewBox="0 0 160 96" aria-hidden="true" focusable="false">
    <rect x="22" y="30" width="116" height="58" rx="10" fill="#f3f8f8" stroke="#14746f" strokeWidth="2" strokeDasharray="6 5"/>
    <g transform="rotate(-7 80 40)"><path d="M62 8h26l12 12v42H62z" fill="#fff" stroke="#51606e" strokeWidth="2" strokeLinejoin="round"/><path d="M88 8v12h12" fill="none" stroke="#51606e" strokeWidth="2"/>
      {note(68, 28, '#ffe27a', 11)}{note(83, 28, '#a9e8c1', 11)}{note(68, 43, '#ffb9c9', 11)}{note(83, 43, '#bcd9ff', 11)}</g>
    <path d="M80 67v13m-6-6 6 6 6-6" fill="none" stroke="#14746f" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"/>
  </svg>;
}
export function BoardDrawing() {
  return <svg viewBox="0 0 160 96" aria-hidden="true" focusable="false">
    <rect x="8" y="8" width="144" height="80" rx="8" fill="#fff" stroke="#b9c6cf" strokeWidth="2"/>
    {note(22, 22, '#ffe27a', 26)}{note(22, 54, '#a9e8c1', 26)}{note(62, 38, '#ffb9c9', 26)}
    <path d="M48 35h8q4 0 4 6v6" fill="none" stroke="#51606e" strokeWidth="2"/>
    <rect x="102" y="34" width="34" height="34" rx="2" fill="#bcd9ff"/><rect x="98" y="30" width="42" height="42" fill="none" stroke="#14746f" strokeWidth="2"/>
    {[[98, 30], [140, 30], [98, 72], [140, 72]].map(([x, y]) => <rect key={`${x} ${y}`} x={x - 3} y={y - 3} width="6" height="6" fill="#fff" stroke="#14746f" strokeWidth="2"/>)}
    <path d="M108 48h20M108 55h13" stroke="#36607f" strokeWidth="3" strokeLinecap="round"/>
  </svg>;
}
