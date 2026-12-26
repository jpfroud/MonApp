import { useState } from 'react';
import { X } from 'lucide-react';
import type { BreakoutSession } from './BreakoutFrames';
import { Icon } from './ui';
import { t } from './i18n/text.ts';

/** Dit à chacun que des groupes sont ouverts, et mène à leur fenêtre : sans elle, rien ne prévenait les participants. */
export default function BreakoutNotice({ session, open }: { session: BreakoutSession; open: (trigger: HTMLButtonElement) => void }) {
  /** Fermée, l’annonce revient si la personne change de groupe ou si d’autres groupes commencent. */
  const [closed, setClosed] = useState('');
  const current = `${session.id}:${session.frameId ?? ''}`;
  if (closed === current) return null;
  const group = session.rooms.find(({ frameId }) => frameId === session.frameId);
  return <div className="board-attention">
    <Icon name="boards" size={16}/>
    <span role="status">{group ? t('Vous êtes dans « {name} ».', { name: group.name })
      : session.canControl ? t('Les groupes d’atelier sont ouverts.') : t('{name} a ouvert les groupes.', { name: session.host.name })}</span>
    <button type="button" className="button button-secondary" aria-haspopup="dialog" onClick={event => open(event.currentTarget)}>
      {session.canControl ? t('Gérer les groupes') : group ? t('Changer de groupe') : t('Choisir un groupe')}</button>
    <button type="button" className="icon-button" aria-label={t('Fermer')} onClick={() => setClosed(current)}><X size={16} aria-hidden="true"/></button>
  </div>;
}
