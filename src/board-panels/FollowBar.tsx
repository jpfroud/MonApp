import type { CSSProperties } from 'react';
import { Icon, IconButton } from '../ui';
import { markedName, PersonAvatar, type AvatarPerson } from '../visitor/identity';
import { followersLabel, type Follower } from './follow-state';
import './people.css';
import { t } from '../i18n/text.ts';

type Followed = AvatarPerson & { held: boolean };

/** Bandeaux du suivi, en bas au centre : proposition reçue, personne suivie, personnes qui me suivent. */
export default function FollowBar({ offer, accept, dismiss, followed, stop, leave, followers, count, holding, hold, release, showPeople }: {
  offer?: AvatarPerson | null;
  accept: () => void;
  dismiss: () => void;
  followed?: Followed;
  stop: () => void;
  /** Quitte une vue retenue ; la première demande prévient, la seconde l’exécute. */
  leave: () => void;
  followers: readonly Follower[];
  count: number;
  holding: boolean;
  /** Absent si la personne n’anime pas ou qu’une autre activité guide déjà le groupe. */
  hold?: (active: boolean) => void;
  release: () => void;
  showPeople: () => void;
}) {
  return <>
    {offer && <div className="board-attention follow-banner">
      <Icon name="people" size={17}/><span role="status">{t('{markedName} vous propose de suivre sa vue.', { markedName: markedName(offer, 40) })}</span>
      <button type="button" className="button button-primary" onClick={accept}>{t('Suivre')}</button>
      <IconButton icon="close" label={t('Ignorer la proposition')} onClick={dismiss}/>
    </div>}
    {followed && <div className="board-attention follow-banner" data-held={followed.held || undefined}>
      <PersonAvatar name={followed.name} color={followed.color} animal={followed.animal} small/>
      {followed.held ? <><span role="status"><strong>{t('{name} guide votre vue', { name: followed.name })}</strong><small>{t('Vous pourrez vous déplacer quand les vues seront libérées.')}</small></span><button type="button" className="button button-secondary" onClick={leave}>{t('Quitter')}</button></>
        : <><span role="status">{t('Vous suivez {markedName}', { markedName: markedName(followed, 40) })}</span>
          <button type="button" className="button button-secondary" aria-label={t('Arrêter de suivre {markedName}', { markedName: markedName(followed) })} onClick={stop}>{t('Arrêter')}</button></>}
    </div>}
    {count > 0 && <div className="board-attention follow-banner follow-banner--guide">
      <button type="button" className="follow-banner__people" aria-label={t('Voir les personnes qui suivent votre vue')} title={followers.map(person => markedName(person)).join(', ')}
        onClick={showPeople}>{followers.slice(0, 3).map(({ id, name, color, animal }) => <PersonAvatar key={id} name={name} color={color} animal={animal} small/>)}</button>
      <span role="status">{followersLabel(followers, count)}</span>
      {hold && <button type="button" className={`button ${holding ? 'button-primary' : 'button-secondary'}`}
        title={holding ? t('Chacun retrouve sa navigation, sans cesser de vous suivre') : t('Personne ne quitte votre vue tant que vous guidez')}
        onClick={() => hold(!holding)}>{holding ? t('Les libérer') : t('Garder les vues avec moi')}</button>}
      <button type="button" className="button button-secondary" title={t('Plus personne ne suit votre vue')} onClick={release}>{t('Arrêter le suivi')}</button>
    </div>}
  </>;
}

export function FollowFrame({ color }: { color?: string }) {
  return <div className="follow-frame" aria-hidden="true" style={color ? { '--follow-color': color } as CSSProperties : undefined}/>;
}
