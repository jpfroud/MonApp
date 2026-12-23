import './held-images.css';
import type { BoardObject } from '../model';
import { Icon } from '../ui';
import { heldNames } from './held-images';

/** À la fin d’une manche : rien ne se pose sans que la personne le demande ici. */
export default function HeldImages({ objects, waiting, place, drop }: { objects: readonly BoardObject[]; waiting: boolean; place?: () => void; drop: () => void }) {
  const { one, many } = heldNames(objects);
  const count = objects.length;
  return <div className="board-attention held-images">
    <Icon name={many === 'tableaux' ? 'panel' : 'image'} size={16}/>
    <span role="status">{count === 1 ? `Votre ${one} ${waiting ? 'attend' : 'attendait'} la fin du mode privé.`
      : `Vos ${count} ${many} ${waiting ? 'attendent' : 'attendaient'} la fin du mode privé.`}</span>
    {place && <button type="button" className="button button-primary" onClick={place}>{count === 1 ? `Poser mon ${one}` : `Poser mes ${many}`}</button>}
    <button type="button" className="button button-secondary" onClick={drop}>Abandonner</button>
  </div>;
}
