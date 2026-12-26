import { ArrowRight, CircleCheck } from 'lucide-react';
import type { ReactNode } from 'react';
import type { ApiError } from '../home/workspace-api';
import { adminHref, adminSections, type AdminSection } from './admin-place';
import SettingsBlock, { Feedback } from './shared';
import { locale, plural, t } from '../i18n/text.ts';

type Count = { total: number; limit: number };
type Check = { code: string; count?: number; mode?: string };
export type Overview = {
  members: Count & { suspended: number }; rooms: Count; boards: { active: number; archived: number; limit: number };
  invites: { pending: number; limit: number; nextExpiry: string | null }; checks: Check[];
};
type Notice = { key: string; text: string; to: AdminSection | 'salons' };

const checks: Record<string, { to: Notice['to']; text: (count: number, mode?: string) => string }> = {
  suspended_owners: { to: 'membres', text: count => plural(count, 'Une personne suspendue possède encore des tableaux actifs.', '{count} personnes suspendues possèdent encore des tableaux actifs.', { count }) },
  archives_expiring: { to: 'donnees', text: count => plural(count, 'Une archive ne pourra plus être restaurée d’ici 7 jours.', '{count} archives ne pourront plus être restaurées d’ici 7 jours.', { count }) },
  visitor_links_open: { to: 'partage', text: (_, mode) => mode === 'contribute' ? t('Les liens visiteurs sont ouverts en lecture et en contribution.') : t('Les liens visiteurs sont ouverts en lecture.') },
  classification_missing: { to: 'donnees', text: () => t('Aucun niveau de classification n’est publié.') },
  classification_draft: { to: 'donnees', text: () => t('Un brouillon de classification attend sa publication.') },
  boards_unclassified: { to: 'donnees', text: count => plural(count, 'Un tableau actif n’a pas de niveau de classification.', '{count} tableaux actifs n’ont pas de niveau de classification.', { count }) },
  automation_draft: { to: 'donnees', text: () => t('Un brouillon de classification automatique attend sa publication.') },
  discovery_unscheduled: { to: 'donnees', text: () => t('Des règles de détection existent, mais aucune analyse n’est planifiée.') },
  rooms_empty: { to: 'salons', text: count => plural(count, 'Un salon n’a aucun membre.', '{count} salons n’ont aucun membre.', { count }) },
};
const shortDate = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/** Réglages à vérifier, dans l’ordre ci-dessus. Un code inconnu, venu d’un serveur plus récent, reste muet. */
function notices({ members, rooms, boards, invites, checks: reported }: Overview): Notice[] {
  const limits = ([
    ['members', 'membres', members, ({ total, limit }: Count) => t('L’espace compte {total} membres, sur {limit} au plus.', { total, limit })],
    ['rooms', 'salons', rooms, ({ total, limit }: Count) => t('L’espace compte {total} salons, sur {limit} au plus.', { total, limit })],
    ['boards', 'donnees', { total: boards.active, limit: boards.limit }, ({ total, limit }: Count) => t('L’espace compte {total} tableaux actifs, sur {limit} au plus.', { total, limit })],
    ['invites', 'membres', { total: invites.pending, limit: invites.limit }, ({ total, limit }: Count) => t('L’espace compte {total} invitations en attente, sur {limit} au plus.', { total, limit })],
  ] as const).filter(([, , { total, limit }]) => total >= limit * .9)
    .map(([key, to, count, text]) => ({ key, to, text: text(count) }));
  return [...limits, ...Object.entries(checks).flatMap(([code, { to, text }]) => {
    const check = reported.find(item => item.code === code);
    return check ? [{ key: code, to, text: text(check.count ?? 0, check.mode) }] : [];
  })];
}

const joined = (...parts: (string | number | undefined)[]) => parts.filter(Boolean).join(' · ');

function Tile({ name, value, hint, href, onClick }: { name: string; value: number; hint: string; href?: string; onClick?: () => void }) {
  const content: ReactNode = <><span>{name}</span><strong>{value}</strong><small>{hint}</small></>;
  return <li>{href ? <a href={href}>{content}</a> : onClick ? <button type="button" onClick={onClick}>{content}</button> : <div>{content}</div>}</li>;
}

export default function AdminOverview({ organizationId, overview, failure, refresh, openRooms }: {
  organizationId: string; overview: Overview | null; failure: ApiError | null; refresh: () => void; openRooms: () => void;
}) {
  if (!overview) return failure?.code === 'not_found'
    ? <p className="muted" role="status">{t('La vue d’ensemble arrivera avec la prochaine mise à jour du serveur. Les autres rubriques sont disponibles.')}</p>
    : failure ? <Feedback error={failure.message} refresh={refresh}/> : <p className="muted" role="status">{t('Chargement de la vue d’ensemble…')}</p>;
  const { members, rooms, boards, invites } = overview;
  const list = notices(overview);
  const expiry = invites.nextExpiry && shortDate.format(new Date(invites.nextExpiry));
  return <>
    {failure && <Feedback error={failure.message} refresh={refresh}/>}
    <ul className="admin-tiles" aria-label={t('Chiffres de l’espace')}>
      <Tile name={t('Membres')} value={members.total} href={adminHref(organizationId, 'membres')}
        hint={joined(t('sur {limit}', { limit: members.limit }), members.suspended && plural(members.suspended, '{count} suspendu', '{count} suspendus', { count: members.suspended }))}/>
      <Tile name={t('Salons')} value={rooms.total} onClick={openRooms} hint={t('sur {limit}', { limit: rooms.limit })}/>
      <Tile name={t('Tableaux actifs')} value={boards.active} hint={joined(t('sur {limit}', { limit: boards.limit }), boards.archived && plural(boards.archived, '{count} archivé', '{count} archivés', { count: boards.archived }))}/>
      <Tile name={t('Invitations en attente')} value={invites.pending} href={adminHref(organizationId, 'membres')}
        hint={!expiry ? t('aucun lien actif') : invites.pending === 1 ? t('expire le {date}', { date: expiry }) : t('la première expire le {date}', { date: expiry })}/>
    </ul>
    <SettingsBlock title={t('Réglages à vérifier')}>
      {list.length ? <ul className="admin-checks">{list.map(({ key, text, to }) => <li key={key}><span>{text}</span>
        {to === 'salons' ? <button type="button" className="text-button" onClick={openRooms}>{t('Ouvrir les salons')}{' '}<ArrowRight size={15} aria-hidden="true"/></button>
          : <a className="text-button" href={adminHref(organizationId, to)}>{t('Ouvrir {name}', { name: adminSections.find(({ id }) => id === to)?.label ?? '' })}{' '}<ArrowRight size={15} aria-hidden="true"/></a>}
      </li>)}</ul> : <p className="admin-clear"><CircleCheck size={18} aria-hidden="true"/>{' '}{t('Rien à vérifier pour l’instant.')}</p>}
    </SettingsBlock>
  </>;
}
