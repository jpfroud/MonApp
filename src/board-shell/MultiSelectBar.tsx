import './multi-select-bar.css';

/** Remplace les barres du bas pendant « Choisir plusieurs ». */
export default function MultiSelectBar({ count, done }: { count: number; done: () => void }) {
  return <div className="multi-select-bar" role="group" aria-label="Choisir plusieurs objets">
    <p role="status">{count ? `${count} objet${count > 1 ? 's' : ''} choisi${count > 1 ? 's' : ''}` : 'Touchez les objets à choisir'}</p>
    <button type="button" onClick={done}>Terminé</button>
  </div>;
}
