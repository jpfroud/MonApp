import './held-images.css';
import { Icon } from '../ui';

/** À la fin d’une manche : rien ne se pose sans que la personne le demande ici. */
export default function HeldImages({ count, waiting, place, drop }: { count: number; waiting: boolean; place?: () => void; drop: () => void }) {
  return <div className="board-attention held-images">
    <Icon name="image" size={16}/>
    <span role="status">{count === 1 ? `Votre image ${waiting ? 'attend' : 'attendait'} la fin du mode privé.`
      : `Vos ${count} images ${waiting ? 'attendent' : 'attendaient'} la fin du mode privé.`}</span>
    {place && <button type="button" className="button button-primary" onClick={place}>{count === 1 ? 'Poser mon image' : 'Poser mes images'}</button>}
    <button type="button" className="button button-secondary" onClick={drop}>Abandonner</button>
  </div>;
}
