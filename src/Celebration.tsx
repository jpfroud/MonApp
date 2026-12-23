import { memo } from 'react';
import type { BoardReaction } from './model';
import './celebration.css';

const colors = ['#f6b73c', '#f2647a', '#4fb8d8', '#58b87a', '#9b7be0'];
// Trajets fixes : la même pluie chez tout le monde, sans calcul à chaque réaction.
const pieces = Array.from({ length: 44 }, (_, index) => ({
  left: `${(index * 37 + 11) % 100}%`,
  background: colors[index % colors.length],
  animationDelay: `${(index * 53) % 420}ms`,
  animationDuration: `${1500 + (index * 71) % 900}ms`,
  '--drift': `${(index * 29) % 90 - 45}px`,
  '--turn': `${360 + (index * 67) % 540}deg`,
}));

/** Pluies simultanées : au-delà, plusieurs personnes qui célèbrent ensemble alourdiraient l’écran sans rien montrer de plus. */
const rainLimit = 3;

/** Pluie de confettis sur l’écran de chaque personne quand quelqu’un lance des confettis. */
export default memo(function Celebration({ reactions }: { reactions: readonly BoardReaction[] }) {
  return <>{reactions.filter(({ kind }) => kind === 'confetti').slice(-rainLimit).map(({ id }) => <div key={id} className="celebration" data-testid="celebration" aria-hidden="true">
    {pieces.map((style, index) => <i key={index} style={style}/>)}
  </div>)}</>;
});
