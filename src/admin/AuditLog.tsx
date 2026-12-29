import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { ClassificationAudit } from '../board-classification';
import { downloadFile } from '../board-files';
import { errorText } from '../error-text';
import { roomRoleLabels, type Room, type RoomRole } from '../home/home-data';
import { ApiError, request } from '../home/workspace-api';
import { getApiError } from '../model';
import OrganizationAuditFilters, { appendAuditFilters, type AuditFilters } from '../OrganizationAuditFilters';
import type { AdminMember } from './AdminMembers';
import { auditLabels } from './audit-labels';
import SettingsBlock, { Feedback } from './shared';
import { locale, t } from '../i18n/text.ts';

type AuditRole = RoomRole | 'owner' | 'administrator' | 'member' | 'guest';
type AuditEvent = {
  id: string;
  type: string;
  actorId: string | null;
  subjectId: string | null;
  /** Seulement si une autre personne que l’ancien propriétaire a décidé du transfert. */
  previousOwnerId?: string;
  boardId: string | null;
  /** Un tableau que cette personne n’ouvre pas : le journal dit ce qui s’y est passé, jamais lequel. */
  boardWithheld?: true;
  spaceId: string | null;
  previousRole: AuditRole | null;
  role: AuditRole | null;
  createdAt: string;
  classification?: ClassificationAudit;
  placement?: { previousSpaceId: string; spaceId: string | null };
};
type AuditPage = { events: AuditEvent[]; nextCursor: string | null };

const roleLabels: Record<AuditRole, string> = { ...roomRoleLabels, owner: t('Propriétaire'), administrator: t('Administrateur'), member: t('Membre'), guest: t('Invité') };
const auditDate = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' });

const liftedLabels = { copy: t('Copie et sortie du contenu réservées'), ai: t('IA fermée'), visitors: t('Liens visiteurs refusés') };

/** Ce qui protégeait le tableau, ce qui le protège encore ; sur la ligne d’un départ, quand et par qui la restriction était tombée. */
function LiftedRestriction({ level, lifted, person }: { level: ClassificationAudit; lifted: NonNullable<ClassificationAudit['lifted']>; person: (id: string) => ReactNode }) {
  const names = lifted.restrictions?.map(name => liftedLabels[name]).join(', ');
  return <>
    {lifted.at && <div><dt>{t('Dernière restriction levée avant ce départ')}</dt><dd>{auditDate.format(new Date(lifted.at))} UTC{lifted.actorId && <>, {person(lifted.actorId)}</>}</dd></div>}
    <div><dt>{t('Avant')}</dt><dd>{names ? <><bdi>{level.previous?.name ?? t('Non classifié')}</bdi> · {names}</> : t('Niveau restreint posé par l’analyse automatique')}</dd></div>
    <div><dt>{t('Après')}</dt><dd><bdi>{level.label?.name ?? t('Non classifié')}</bdi> · {t('Restriction levée')}</dd></div>
    {level.reason && <div><dt>{t('Motif')}</dt><dd>{level.reason}</dd></div>}
  </>;
}

/** Journal d’audit : filtres, pages et fichier CSV. Les filtres appliqués survivent à un changement de rubrique, pas la lecture. */
export default function AuditLog({ path, accountId, members, rooms, filters, setFilters }: {
  path: string; accountId: string; members: AdminMember[] | null; rooms: readonly Room[] | null; filters: AuditFilters; setFilters: (filters: AuditFilters) => void;
}) {
  const [page, setPage] = useState<AuditPage | null>(null);
  const [history, setHistory] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState('');
  const reading = useRef<AbortController | null>(null);
  const downloading = useRef<AbortController | null>(null);
  const list = useRef<HTMLOListElement>(null);
  const cursor = history.at(-1);
  const names = new Map(members?.map(member => [member.userId, member.name]));
  // Deux personnes peuvent porter le même nom : le début de l’identifiant les distingue, sans montrer leur adresse.
  const person = (id: string) => {
    const name = names.get(id);
    return name ? <><bdi>{name}</bdi> <small>{id.slice(0, 8)}</small></> : id;
  };
  // L’identifiant reste lisible à côté du nom : le filtre « Objet » le demande.
  const room = (id: string) => {
    const name = rooms?.find(item => item.id === id)?.name;
    return name ? <>{name} <small>{id}</small></> : id;
  };

  const load = useCallback(({ cursor, navigated }: { cursor?: string; navigated?: string[] } = {}) => {
    reading.current?.abort();
    const controller = new AbortController();
    reading.current = controller;
    const params = new URLSearchParams({ limit: '20' });
    appendAuditFilters(params, filters);
    if (cursor) params.set('cursor', cursor);
    setBusy(true);
    setError('');
    void request<AuditPage>(`${path}/audit?${params}`, controller.signal, 'GET', undefined, { 'X-Canevif-Account': accountId }).then(result => {
      if (controller.signal.aborted) return;
      if (!Array.isArray(result.events)) throw new Error(t('Le journal est indisponible.'));
      setPage(result);
      if (navigated) { setHistory(navigated); list.current?.scrollTo(0, 0); }
    }).catch((failure: unknown) => {
      if (controller.signal.aborted) return;
      if (failure instanceof ApiError && [401, 403, 404].includes(failure.status)) setPage(null);
      setError(errorText(failure, t('Le journal est indisponible.')));
    }).finally(() => { if (!controller.signal.aborted) setBusy(false); });
  }, [path, filters, accountId]);

  function applyFilters(next: AuditFilters) {
    reading.current?.abort();
    setPage(null);
    setHistory([]);
    setExportError('');
    setFilters({ ...next });
  }

  async function exportLog() {
    if (downloading.current) return;
    const controller = new AbortController();
    downloading.current = controller;
    setExporting(true);
    setExportError('');
    const params = appendAuditFilters(new URLSearchParams({ details: 'classification' }), filters);
    try {
      const response = await fetch(`${path}/audit/export?${params}`, {
        mode: 'same-origin', credentials: 'same-origin', redirect: 'error', cache: 'no-store',
        headers: { 'X-Canevif-Account': accountId },
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(8_000)]),
      });
      if (!response.ok) {
        const data = await response.json().catch(() => null);
        if (!controller.signal.aborted && [401, 403, 404].includes(response.status)) {
          reading.current?.abort();
          setPage(null);
          setHistory([]);
          setBusy(false);
        }
        throw new Error(getApiError(data, t('L’export du journal est indisponible.')));
      }
      if (!response.headers.get('Content-Type')?.toLowerCase().startsWith('text/csv;')) throw new Error(t('Le fichier d’audit est indisponible.'));
      const blob = await response.blob();
      if (!controller.signal.aborted && downloading.current === controller) {
        downloadFile(blob, t('journal-audit-{day}.csv', { day: new Date().toISOString().slice(0, 10) }));
      }
    } catch (error) {
      if (!controller.signal.aborted) setExportError(error instanceof Error && error.name === 'Error' ? error.message : t('L’export du journal est indisponible.'));
    } finally {
      if (downloading.current === controller) {
        downloading.current = null;
        setExporting(false);
      }
    }
  }

  useEffect(() => {
    load();
    return () => reading.current?.abort();
  }, [load]);

  useLayoutEffect(() => () => {
    downloading.current?.abort();
    downloading.current = null;
  }, [accountId, path]);

  useEffect(() => {
    function revalidate() { if (!document.hidden) load({ cursor }); }
    document.addEventListener('visibilitychange', revalidate);
    window.addEventListener('focus', revalidate);
    return () => {
      document.removeEventListener('visibilitychange', revalidate);
      window.removeEventListener('focus', revalidate);
    };
  }, [cursor, load]);

  return <SettingsBlock title={t('Actions enregistrées')}>
    <div className="workspace-details-content">
      <p className="workspace-help">{t('Le journal garde les 10 000 dernières actions de chaque sorte : administration de l’espace, partage des tableaux, classification des tableaux, contenus.')}</p>
      <OrganizationAuditFilters applied={filters} members={members} eventLabels={auditLabels}
        busy={busy || exporting} onApply={applyFilters} onExport={() => void exportLog()}/>
      <Feedback error={error}/>
      <Feedback error={exportError}/>
      {busy && <p className="workspace-help" role="status">{t('Chargement du journal…')}</p>}
      {exporting && <p className="workspace-help" role="status">{t('Préparation du fichier d’audit…')}</p>}
      {page?.events.length === 0 && <p className="workspace-help">{t('Aucune action enregistrée.')}</p>}
      {!!page?.events.length && <ol ref={list} className="workspace-audit-list" aria-label={t('Actions de l’organisation')}>
        {page.events.map(item => {
          const emptyLevel = item.type === 'space.classification.default_changed' ? t('Héritage de l’organisation') : t('Non classifié');
          return <li key={item.id}>
            <header><strong>{auditLabels[item.type] ?? item.type}</strong><time dateTime={item.createdAt}>{auditDate.format(new Date(item.createdAt))} UTC</time></header>
            <dl>
              {item.actorId && <div><dt>{t('Par')}</dt><dd>{item.type === 'board.classification.automatic_changed' ? t('Classification automatique')
                : item.type === 'organization.ownership.assigned' ? t('Exploitation du serveur') : person(item.actorId)}</dd></div>}
              {item.subjectId && (item.type === 'board.group.role_changed' || item.type === 'space.group.role_changed'
                ? <div><dt>{t('Groupe d’annuaire')}</dt><dd>{item.subjectId.slice(0, 8)}</dd></div>
                : item.type === 'organization.invite.created' || item.type === 'organization.invite.revoked' ? <div><dt>{t('Invitation')}</dt><dd>{item.subjectId.slice(0, 8)}</dd></div>
                : item.type.startsWith('board.visitor_link.') ? <div><dt>{t('Lien visiteur')}</dt><dd>{item.subjectId.slice(0, 8)}</dd></div>
                : item.type.startsWith('board.version.') ? <div><dt>{t('Version')}</dt><dd>{item.subjectId.slice(0, 8)}</dd></div>
                : item.type.startsWith('board.outline_step.') ? <div><dt>{t('Étape')}</dt><dd>{item.subjectId.slice(0, 8)}</dd></div>
                : <div><dt>{t('Membre')}</dt><dd>{person(item.subjectId)}</dd></div>)}
              {item.previousOwnerId && <div><dt>{t('Ancien propriétaire')}</dt><dd>{person(item.previousOwnerId)}</dd></div>}
              {item.placement ? <>
                <div><dt>{t('Salon précédent')}</dt><dd>{room(item.placement.previousSpaceId)}</dd></div>
                <div><dt>{t('Salon de destination')}</dt><dd>{item.placement.spaceId ? room(item.placement.spaceId) : t('Aucun')}</dd></div>
              </> : item.spaceId && <div><dt>{t('Salon')}</dt><dd>{room(item.spaceId)}</dd></div>}
              {(item.boardId || item.boardWithheld) && <div><dt>{t('Tableau')}</dt><dd>{item.boardId ?? t('Un tableau que vous n’ouvrez pas')}</dd></div>}
              {(item.previousRole || item.role) && <div><dt>{t('Rôle')}</dt><dd>{item.previousRole ? roleLabels[item.previousRole] : t('Aucun')} → {item.role ? roleLabels[item.role] : t('Aucun')}</dd></div>}
              {item.classification?.lifted ? <LiftedRestriction level={item.classification} lifted={item.classification.lifted} person={person}/> : item.classification && <>
                {!item.boardWithheld && <div><dt>{t('Niveau précédent')}</dt><dd>{item.classification.previous?.name ?? emptyLevel}</dd></div>}
                <div><dt>{t('Niveau attribué')}</dt><dd>{item.classification.label?.name ?? emptyLevel}</dd></div>
                {item.classification.reason && <div><dt>{t('Motif')}</dt><dd>{item.classification.reason}</dd></div>}
              </>}
            </dl>
          </li>;
        })}
      </ol>}
      <div className="workspace-actions">
        <button className="button button-secondary" type="button" disabled={busy} onClick={() => load({ navigated: [] })}>{t('Actualiser le journal')}</button>
        {page && <>
          <button className="button button-secondary" type="button" disabled={busy || !history.length} onClick={() => load({ cursor: history.at(-2), navigated: history.slice(0, -1) })}>{t('Actions plus récentes')}</button>
          <button className="button button-secondary" type="button" disabled={busy || !page.nextCursor} onClick={() => page.nextCursor && load({ cursor: page.nextCursor, navigated: [...history, page.nextCursor] })}>{t('Actions plus anciennes')}</button>
        </>}
      </div>
    </div>
  </SettingsBlock>;
}
