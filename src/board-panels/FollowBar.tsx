import type { CSSProperties } from 'react';
import { Avatar, Icon, IconButton } from '../ui';
import { followersLabel, type Follower } from './follow-state';
import './people.css';

type Followed = { name: string; color?: string; held: boolean };

/** Bandeaux du suivi, en bas au centre : proposition reçue, personne suivie, personnes qui me suivent. */
export default function FollowBar({ offer, accept, dismiss, followed, stop, followers, count, holding, hold, release, showPeople }: {
  offer?: { name: string } | null;
  accept: () => void;
  dismiss: () => void;
  followed?: Followed;
  stop: () => void;
  followers: Follower[];
  count: number;
  holding: boolean;
  /** Absent si la personne n’anime pas ou qu’une autre activité guide déjà le groupe. */
  hold?: (active: boolean) => void;
  release: () => void;
  showPeople: () => void;
}) {
  return <>
    {offer && <div className="board-attention follow-banner">
      <Icon name="people" size={17}/><span role="status">{offer.name} vous propose de suivre sa vue.</span>
      <button type="button" className="button button-primary" onClick={accept}>Suivre</button>
      <IconButton icon="close" label="Ignorer la proposition" onClick={dismiss}/>
    </div>}
    {followed && <div className="board-attention follow-banner" data-held={followed.held || undefined}>
      <Avatar name={followed.name} color={followed.color} small decorative/>
      {followed.held ? <span role="status"><strong>{followed.name} guide votre vue</strong><small>La navigation vous revient quand cette personne rend la main.</small></span>
        : <><span role="status">Vous suivez {followed.name}</span>
          <button type="button" className="button button-secondary" aria-label={`Arrêter de suivre ${followed.name}`} onClick={stop}>Arrêter</button></>}
    </div>}
    {count > 0 && <div className="board-attention follow-banner">
      <button type="button" className="follow-banner__people" aria-label="Voir les personnes qui suivent votre vue" title={followers.map(({ name }) => name).join(', ')}
        onClick={showPeople}>{followers.slice(0, 3).map(({ id, name, color }) => <Avatar key={id} name={name} color={color} small decorative/>)}</button>
      <span role="status">{followersLabel(followers, count)}</span>
      {hold && <button type="button" className={`button ${holding ? 'button-primary' : 'button-secondary'}`}
        title={holding ? 'Chacun retrouve sa navigation, sans cesser de vous suivre' : 'Personne ne quitte votre vue tant que vous guidez'}
        onClick={() => hold(!holding)}>{holding ? 'Rendre la main' : 'Prendre la main'}</button>}
      <button type="button" className="button button-secondary" aria-label="Libérer les personnes qui suivent votre vue" onClick={release}>Libérer</button>
    </div>}
  </>;
}

export function FollowFrame({ color }: { color?: string }) {
  return <div className="follow-frame" aria-hidden="true" style={color ? { '--follow-color': color } as CSSProperties : undefined}/>;
}
