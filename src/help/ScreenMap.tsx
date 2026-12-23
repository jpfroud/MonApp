/** Repères de l’écran d’un tableau, numérotés comme la liste qui suit. */
const places = [
  { x: 14, y: 14, w: 178, h: 30, at: [103, 29], name: 'Le tableau' },
  { x: 366, y: 14, w: 260, h: 30, at: [496, 29], name: 'L’équipe' },
  { x: 14, y: 96, w: 32, h: 172, at: [30, 182], name: 'Les outils' },
  { x: 262, y: 316, w: 116, h: 30, at: [320, 331], name: 'Les présents' },
  { x: 474, y: 316, w: 152, h: 30, at: [550, 331], name: 'La vue' },
] as const;

export default function ScreenMap() {
  return <figure className="help-screen">
    <svg viewBox="0 0 640 360" role="img" aria-label={`Écran d’un tableau : ${places.map(({ name }, index) => `${index + 1}, ${name.toLowerCase()}`).join(' ; ')}.`}>
      <rect className="help-screen__board" width="640" height="360" rx="14"/>
      <g className="help-screen__content">
        <rect x="150" y="104" width="84" height="84" rx="4" fill="#ffe98a"/>
        <rect x="252" y="104" width="84" height="84" rx="4" fill="#c9eedd"/>
        <rect x="150" y="206" width="84" height="66" rx="4" fill="#ffd2c4"/>
        <rect x="424" y="118" width="112" height="60" rx="12" fill="#dbe7ff"/>
        <path d="M344 146h66m-9-7 9 7-9 7" fill="none" stroke="#5b7285" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"/>
        <path d="M268 246c22-26 34 20 56-4s38 18 58-6" fill="none" stroke="#e06c4f" strokeWidth="4" strokeLinecap="round"/>
      </g>
      {places.map(({ x, y, w, h, at, name }, index) => <g key={name}>
        <rect className={index === 2 ? 'help-screen__tools' : 'help-screen__bar'} x={x} y={y} width={w} height={h} rx="9"/>
        <circle cx={at[0]} cy={at[1]} r="11.5"/>
        <text x={at[0]} y={at[1] + 4.6}>{index + 1}</text>
      </g>)}
    </svg>
  </figure>;
}
