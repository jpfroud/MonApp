import type { ReactNode } from 'react';
import type { StepPlace } from './first-steps';

const teal = '#0a7f7a';
const mist = '#bfeee9';
const graphite = '#263440';
const line = '#9db3bf';
const note = '#ffdf73';
const violet = '#c9bcf7';
const coral = '#ffb199';
const blue = '#2f66e8';

const Pointer = ({ x, y, color = graphite }: { x: number; y: number; color?: string }) =>
  <path transform={`translate(${x} ${y})`} d="M0 0l3.6 17 4.4-6.6 7.8-1.2z" fill={color} stroke="#fff" strokeWidth="1.6" strokeLinejoin="round"/>;

const Person = ({ x, y, color }: { x: number; y: number; color: string }) => <g transform={`translate(${x} ${y})`}>
  <circle r="14" fill={color} stroke="#fff" strokeWidth="2.5"/>
  <circle cy="-3.4" r="4.1" fill="#fff"/><path d="M-7.6 8.4a7.8 7.8 0 0 1 15.2 0" fill="#fff"/>
</g>;

/** Dessins propres à Canevif, une scène par étape. */
const scenes: Record<StepPlace, ReactNode> = {
  name: <>
    <rect x="50" y="27" width="196" height="46" rx="13" fill="#fff" className="first-steps__paper"/>
    <rect x="60" y="37" width="26" height="26" rx="8" fill={teal}/>
    <path d="M67 45.5h12M67 50.5h12M67 55.5h7" stroke="#fff" strokeWidth="2.2" strokeLinecap="round"/>
    <rect x="97" y="39" width="104" height="22" rx="5" fill="#d9e6ff"/>
    <path d="M104 50h46M157 50h32" stroke={graphite} strokeWidth="7" strokeLinecap="round"/>
    <path d="M205 38v24" stroke={blue} strokeWidth="2.4" strokeLinecap="round" className="first-steps__caret"/>
    <Pointer x={214} y={58}/>
  </>,
  note: <>
    <rect x="46" y="10" width="34" height="80" rx="10" fill={graphite}/>
    <rect x="50.5" y="36.5" width="25" height="27" rx="7" fill={blue}/>
    <path d="M57 43.5h12v8l-4.5 5H57z" fill={note}/>
    <path d="M57.5 23h11M57.5 77h11" stroke="#8ea2b1" strokeWidth="3" strokeLinecap="round"/>
    <path d="M90 50c22-20 40-20 60-6" fill="none" stroke={teal} strokeWidth="2.2" strokeLinecap="round" strokeDasharray="1 7"/>
    <g className="first-steps__drop">
      <path d="M163 20h56a4 4 0 0 1 4 4v40L207 80h-44a4 4 0 0 1-4-4V24a4 4 0 0 1 4-4z" fill={note}/>
      <path d="M223 64h-12a4 4 0 0 0-4 4v12z" fill="#e9bf45"/>
      <path d="M170 35h38M170 47h28" stroke="#8a6a12" strokeWidth="4.5" strokeLinecap="round"/>
    </g>
    <Pointer x={226} y={66}/>
  </>,
  shape: <>
    <rect x="44" y="26" width="62" height="40" rx="10" fill="#fff" stroke={teal} strokeWidth="2.6"/>
    <path d="M58 46h34" stroke={teal} strokeWidth="4.5" strokeLinecap="round"/>
    <path d="M110 46c18 0 14 22 32 22" fill="none" stroke={graphite} strokeWidth="2.6" strokeLinecap="round"/>
    <path d="M138.500 61.500l7 6.500-7 6.500" fill="none" stroke={graphite} strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"/>
    <path d="M168 45.500l22 22.500-22 22.500-22-22.500z" fill={violet}/>
    <g transform="rotate(5 226 46)" className="first-steps__drop">
      <rect x="198" y="18" width="58" height="52" rx="7" fill="#fff"/>
      <rect x="203" y="23" width="48" height="42" rx="4" fill="#d6f0fb"/>
      <circle cx="239" cy="34" r="5" fill="#ffca4b"/>
      <path d="M203 61l15-19 11 12 6-6 16 16a4 4 0 0 1-4 1h-40a4 4 0 0 1-4-4z" fill={teal}/>
    </g>
  </>,
  move: <>
    <g opacity=".75">
      <rect x="26" y="18" width="34" height="26" rx="4" fill={note}/><rect x="30" y="60" width="42" height="24" rx="4" fill={violet}/>
      <rect x="238" y="16" width="38" height="28" rx="4" fill={coral}/><rect x="230" y="62" width="30" height="26" rx="4" fill={note}/>
    </g>
    <g className="first-steps__pan">
      <rect x="84" y="12" width="128" height="76" rx="11" fill="#fff" stroke={blue} strokeWidth="2.6"/>
      <rect x="98" y="26" width="30" height="24" rx="4" fill={mist}/><circle cx="188" cy="66" r="11" fill={coral}/>
      <path d="M148 30v40M128 50h40" stroke={graphite} strokeWidth="2.8" strokeLinecap="round"/>
      <path d="M143 34.500l5-5 5 5M143 65.500l5 5 5-5M132.500 45l-5 5 5 5M163.500 45l5 5-5 5" fill="none" stroke={graphite} strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round"/>
    </g>
  </>,
  share: <>
    <rect x="42" y="16" width="150" height="70" rx="11" fill="#fff"/>
    <rect x="56" y="30" width="30" height="26" rx="4" fill={note}/><rect x="98" y="44" width="40" height="28" rx="6" fill={mist}/>
    <Pointer x={88} y={52} color={teal}/><rect x="99" y="70" width="30" height="10" rx="5" fill={teal}/>
    <g className="first-steps__pan"><Pointer x={142} y={26} color="#7a5fd6"/><rect x="153" y="44" width="30" height="10" rx="5" fill="#7a5fd6"/></g>
    <Person x={206} y={36} color="#7a5fd6"/><Person x={230} y={36} color={teal}/>
    <circle cx="218" cy="67" r="14" fill={blue} stroke="#fff" strokeWidth="2.5"/>
    <path d="M218 61v12M212 67h12" stroke="#fff" strokeWidth="2.6" strokeLinecap="round"/>
  </>,
  end: <>
    <path d="M72 70c18-34 42-44 66-26s46 10 74-20" fill="none" stroke={line} strokeWidth="2.4" strokeLinecap="round" strokeDasharray="1 7"/>
    <rect x="58" y="60" width="26" height="22" rx="4" fill={note}/><rect x="98" y="24" width="28" height="20" rx="5" fill={violet}/>
    <circle cx="158" cy="62" r="12" fill={coral}/>
    <g className="first-steps__drop">
      <path d="M214 80V20" stroke={graphite} strokeWidth="3.2" strokeLinecap="round"/>
      <path d="M215.500 20h30l-8 11 8 11h-30z" fill={teal}/>
      <path d="M204 81h20" stroke={graphite} strokeWidth="3.2" strokeLinecap="round"/>
    </g>
  </>,
};

export default function StepArt({ step }: { step: StepPlace }) {
  return <svg viewBox="0 0 296 100" aria-hidden="true" focusable="false">{scenes[step]}</svg>;
}
