import { memo } from 'react';
import './snow.css';

const flakeCount = 42;
// Trajets fixes : le navigateur anime seul des calques prêts, sans calcul à chaque image ni travail pour le canevas.
const flakes = Array.from({ length: flakeCount }, (_, index) => {
  const size = 3 + (index * 5) % 5;
  const fall = 11 + (index * 7) % 10;
  return {
    left: `${(index * 61 + 7) % 100}%`,
    width: size,
    height: size,
    opacity: .5 + (index % 4) * .12,
    // Un départ négatif : il neige déjà partout quand on coche la case.
    animationDelay: `${-((index * 37) % (fall * 10)) / 10}s`,
    animationDuration: `${fall}s`,
    '--sway': `${(index * 31) % 80 - 40}px`,
  };
});

/** Neige légère devant le tableau et derrière les barres, pour la seule personne qui l’allume. Coupée par « animations réduites ». */
export default memo(function Snow() {
  return <div className="snow" data-testid="snow" aria-hidden="true">{flakes.map((style, index) => <i key={index} style={style}/>)}</div>;
});
