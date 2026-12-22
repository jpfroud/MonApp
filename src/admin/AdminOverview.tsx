import { ArrowRight, CircleCheck } from 'lucide-react';
import type { ReactNode } from 'react';
import type { ApiError } from '../home/workspace-api';
import { adminHref, adminSections, type AdminSection } from './admin-place';
import SettingsBlock, { Feedback } from './shared';

type Count = { total: number; limit: number };
type Check = { code: string; count?: number; mode?: string };
export type Overview = {
  members: Count & { suspended: number }; rooms: Count; boards: { active: number; archived: number; limit: number };
  invites: { pending: number; limit: number; nextExpiry: string | null }; checks: Check[];
};
type Notice = { key: string; text: string; to: AdminSection | 'salons' };

const checks: Record<string, { to: Notice['to']; text: (count: number, mode?: string) => string }> = {
  suspended_owners: { to: 'membres', text: count => count === 1 ? 'Une personne suspendue possède encore des tableaux actifs.' : `${count} personnes suspendues possèdent encore des tableaux actifs.` },
  archives_expiring: { to: 'donnees', text: count => count === 1 ? 'Une archive ne pourra plus être restaurée d’ici 7 jours.' : `${count} archives ne pourront plus être restaurées d’ici 7 jours.` },
  visitor_links_open: { to: 'partage', text: (_, mode) => mode === 'contribute' ? 'Les liens visiteurs sont ouverts en lecture et en contribution.' : 'Les liens visiteurs sont ouverts en lecture.' },
  classification_missing: { to: 'donnees', text: () => 'Aucun niveau de classification n’est publié.' },
  classification_draft: { to: 'donnees', text: () => 'Un brouillon de classification attend sa publication.' },
  boards_unclassified: { to: 'donnees', text: count => count === 1 ? 'Un tableau actif n’a pas de niveau de classification.' : `${count} tableaux actifs n’ont pas de niveau de classification.` },
  automation_draft: { to: 'donnees', text: () => 'Un brouillon de classification automatique attend sa publication.' },
  discovery_unscheduled: { to: 'donnees', text: () => 'Des règles de détection existent, mais aucune analyse n’est planifiée.' },
  rooms_empty: { to: 'salons', text: count => count === 1 ? 'Un salon n’a aucun membre.' : `${count} salons n’ont aucun membre.` },
};
const shortDate = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/** Réglages à vérifier, dans l’ordre ci-dessus. Un code inconnu, venu d’un serveur plus récent, reste muet. */
function notices({ members, rooms, boards, invites, checks: reported }: Overview): Notice[] {
  const limits = ([
    ['membres', 'membres', members.total, members.limit], ['salons', 'salons', rooms.total, rooms.limit],
    ['donnees', 'tableaux actifs', boards.active, boards.limit], ['membres', 'invitations en attente', invites.pending, invites.limit],
  ] as const).filter(([, , total, limit]) => total >= limit * .9)
    .map(([to, name, total, limit]) => ({ key: name, to, text: `L’espace compte ${total} ${name}, sur ${limit} au plus.` }));
  return [...limits, ...Object.entries(checks).flatMap(([code, { to, text }]) => {
    const check = reported.find(item => item.code === code);
    return check ? [{ key: code, to, text: text(check.count ?? 0, check.mode) }] : [];
  })];
}

function Tile({ name, value, hint, href, onClick }: { name: string; value: number; hint: string; href?: string; onClick?: () => void }) {
  const content: ReactNode = <><span>{name}</span><strong>{value}</strong><small>{hint}</small></>;
  return <li>{href ? <a href={href}>{content}</a> : onClick ? <button type="button" onClick={onClick}>{content}</button> : <div>{content}</div>}</li>;
}

export default function AdminOverview({ organizationId, overview, failure, refresh, openRooms }: {
  organizationId: string; overview: Overview | null; failure: ApiError | null; refresh: () => void; openRooms: () => void;
}) {
  if (!overview) return failure?.code === 'not_found'
    ? <p className="muted" role="status">La vue d’ensemble arrivera avec la prochaine mise à jour du serveur. Les autres rubriques sont disponibles.</p>
    : failure ? <Feedback error={failure.message} refresh={refresh}/> : <p className="muted" role="status">Chargement de la vue d’ensemble…</p>;
  const { members, rooms, boards, invites } = overview;
  const list = notices(overview);
  return <>
    {failure && <Feedback error={failure.message} refresh={refresh}/>}
    <ul className="admin-tiles" aria-label="Chiffres de l’espace">
      <Tile name="Membres" value={members.total} href={adminHref(organizationId, 'membres')}
        hint={`sur ${members.limit}${members.suspended ? ` · ${members.suspended} ${members.suspended === 1 ? 'suspendu' : 'suspendus'}` : ''}`}/>
      <Tile name="Salons" value={rooms.total} onClick={openRooms} hint={`sur ${rooms.limit}`}/>
      <Tile name="Tableaux actifs" value={boards.active} hint={`sur ${boards.limit}${boards.archived ? ` · ${boards.archived} ${boards.archived === 1 ? 'archivé' : 'archivés'}` : ''}`}/>
      <Tile name="Invitations en attente" value={invites.pending} href={adminHref(organizationId, 'membres')}
        hint={invites.nextExpiry ? `${invites.pending === 1 ? 'expire' : 'la première expire'} le ${shortDate.format(new Date(invites.nextExpiry))}` : 'aucun lien actif'}/>
    </ul>
    <SettingsBlock title="Réglages à vérifier">
      {list.length ? <ul className="admin-checks">{list.map(({ key, text, to }) => <li key={key}><span>{text}</span>
        {to === 'salons' ? <button type="button" className="text-button" onClick={openRooms}>Ouvrir les salons <ArrowRight size={15} aria-hidden="true"/></button>
          : <a className="text-button" href={adminHref(organizationId, to)}>Ouvrir {adminSections.find(({ id }) => id === to)?.label} <ArrowRight size={15} aria-hidden="true"/></a>}
      </li>)}</ul> : <p className="admin-clear"><CircleCheck size={18} aria-hidden="true"/> Rien à vérifier pour l’instant.</p>}
    </SettingsBlock>
  </>;
}
