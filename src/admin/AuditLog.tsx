import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ClassificationAudit } from '../board-classification';
import { downloadFile } from '../board-files';
import { roomRoleLabels, type Room, type RoomRole } from '../home/home-data';
import { ApiError, request } from '../home/workspace-api';
import { getApiError } from '../model';
import OrganizationAuditFilters, { appendAuditFilters, type AuditFilters } from '../OrganizationAuditFilters';
import type { AdminMember } from './AdminMembers';
import SettingsBlock, { Feedback } from './shared';

type AuditRole = RoomRole | 'owner' | 'member';
type AuditEvent = {
  id: string;
  type: string;
  actorId: string | null;
  subjectId: string | null;
  boardId: string | null;
  spaceId: string | null;
  previousRole: AuditRole | null;
  role: AuditRole | null;
  createdAt: string;
  classification?: ClassificationAudit;
  placement?: { previousSpaceId: string; spaceId: string };
};
type AuditPage = { events: AuditEvent[]; nextCursor: string | null };

const roleLabels: Record<AuditRole, string> = { ...roomRoleLabels, owner: 'Propriétaire', member: 'Membre' };
const auditLabels: Record<string, string> = {
  'organization.created': 'Organisation créée',
  'organization.invite.created': 'Invitation à l’organisation créée',
  'organization.invite.redeemed': 'Membre ajouté à l’organisation',
  'organization.member.removed': 'Membre retiré de l’organisation',
  'organization.classification.published': 'Catalogue de classification publié',
  'organization.activity_audience.enabled': 'Invitations aux activités autorisées',
  'organization.activity_audience.disabled': 'Invitations aux activités désactivées',
  'board.activity_audience.issued': 'Invitation à une activité ouverte',
  'board.activity_audience.advanced': 'Invitation passée à l’activité suivante',
  'board.activity_audience.revoked': 'Invitation à une activité retirée',
  'organization.discovery.changed': 'Règles de détection modifiées',
  'organization.discovery.schedule_enabled': 'Analyses périodiques activées',
  'organization.discovery.schedule_disabled': 'Analyses périodiques désactivées',
  'organization.classification.automation_enabled': 'Classification automatique activée',
  'organization.classification.automation_disabled': 'Classification automatique désactivée',
  'board.classification.automatic_changed': 'Niveau du tableau ajusté automatiquement',
  'board.synced_copy.created': 'Copie liée ajoutée',
  'space.created': 'Salon privé créé',
  'space.classification.default_changed': 'Défaut de classification du salon modifié',
  'space.member.role_changed': 'Accès au salon modifié',
  'space.group.role_changed': 'Accès du groupe au salon modifié',
  'board.created': 'Tableau créé',
  'board.renamed': 'Tableau renommé',
  'board.moved': 'Tableau déplacé',
  'board.details_changed': 'Informations du tableau modifiées',
  'board.classification.changed': 'Niveau de classification modifié',
  'board.group.role_changed': 'Accès du groupe modifié',
  'board.replay.published': 'Parcours de version partagé',
  'board.replay.revoked': 'Partage d’un parcours retiré',
  'board.duplicated': 'Tableau dupliqué',
  'board.version_restored': 'Version restaurée dans un tableau',
  'board.archived': 'Tableau archivé',
  'board.restored': 'Tableau restauré',
  'board.retention_hold.placed': 'Gel d’archive appliqué',
  'board.retention_hold.released': 'Gel d’archive levé',
  'board.start_view_changed': 'Vue de départ modifiée',
  'board.ownership.transferred': 'Propriété du tableau transférée',
  'board.read_grant.created': 'Jeton de lecture du tableau créé',
  'board.read_grant.revoked': 'Jeton de lecture du tableau révoqué',
  'board.invite.created': 'Invitation au tableau créée',
  'board.invite.redeemed': 'Invitation au tableau utilisée',
  'board.member.role_changed': 'Accès au tableau modifié',
};
const auditDate = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' });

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
  const person = (id: string) => names.get(id) ?? id;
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
    void request<AuditPage>(`${path}/audit?${params}`, controller.signal, 'GET', undefined, { 'X-MonApp-Account': accountId }).then(result => {
      if (controller.signal.aborted) return;
      if (!Array.isArray(result.events)) throw new Error('Le journal est indisponible.');
      setPage(result);
      if (navigated) { setHistory(navigated); list.current?.scrollTo(0, 0); }
    }).catch((failure: unknown) => {
      if (controller.signal.aborted) return;
      if (failure instanceof ApiError && [401, 403, 404].includes(failure.status)) setPage(null);
      setError(failure instanceof Error ? failure.message : 'Le journal est indisponible.');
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
        headers: { 'X-MonApp-Account': accountId },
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
        throw new Error(getApiError(data, 'L’export du journal est indisponible.'));
      }
      if (!response.headers.get('Content-Type')?.toLowerCase().startsWith('text/csv;')) throw new Error('Le fichier d’audit est indisponible.');
      const blob = await response.blob();
      if (!controller.signal.aborted && downloading.current === controller) {
        downloadFile(blob, `journal-audit-${new Date().toISOString().slice(0, 10)}.csv`);
      }
    } catch (error) {
      if (!controller.signal.aborted) setExportError(error instanceof Error && error.name === 'Error' ? error.message : 'L’export du journal est indisponible.');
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

  return <SettingsBlock title="Actions enregistrées">
    <div className="workspace-details-content">
      <OrganizationAuditFilters applied={filters} members={members} eventLabels={auditLabels}
        busy={busy || exporting} onApply={applyFilters} onExport={() => void exportLog()}/>
      <Feedback error={error}/>
      <Feedback error={exportError}/>
      {busy && <p className="workspace-help" role="status">Chargement du journal…</p>}
      {exporting && <p className="workspace-help" role="status">Préparation du fichier d’audit…</p>}
      {page?.events.length === 0 && <p className="workspace-help">Aucune action enregistrée.</p>}
      {!!page?.events.length && <ol ref={list} className="workspace-audit-list" aria-label="Actions de l’organisation">
        {page.events.map(item => {
          const emptyLevel = item.type === 'space.classification.default_changed' ? 'Héritage de l’organisation' : 'Non classifié';
          return <li key={item.id}>
            <header><strong>{auditLabels[item.type] ?? item.type}</strong><time dateTime={item.createdAt}>{auditDate.format(new Date(item.createdAt))} UTC</time></header>
            <dl>
              {item.actorId && <div><dt>Par</dt><dd>{item.type === 'board.classification.automatic_changed' ? 'Classification automatique' : person(item.actorId)}</dd></div>}
              {item.subjectId && (item.type === 'board.group.role_changed' || item.type === 'space.group.role_changed'
                ? <div><dt>Groupe d’annuaire</dt><dd>{item.subjectId.slice(0, 8)}</dd></div>
                : <div><dt>Membre</dt><dd>{person(item.subjectId)}</dd></div>)}
              {item.placement ? <>
                <div><dt>Salon précédent</dt><dd>{room(item.placement.previousSpaceId)}</dd></div>
                <div><dt>Salon de destination</dt><dd>{room(item.placement.spaceId)}</dd></div>
              </> : item.spaceId && <div><dt>Salon</dt><dd>{room(item.spaceId)}</dd></div>}
              {item.boardId && <div><dt>Tableau</dt><dd>{item.boardId}</dd></div>}
              {(item.previousRole || item.role) && <div><dt>Rôle</dt><dd>{item.previousRole ? roleLabels[item.previousRole] : 'Aucun'} → {item.role ? roleLabels[item.role] : 'Aucun'}</dd></div>}
              {item.classification && <>
                <div><dt>Niveau précédent</dt><dd>{item.classification.previous?.name ?? emptyLevel}</dd></div>
                <div><dt>Niveau attribué</dt><dd>{item.classification.label?.name ?? emptyLevel}</dd></div>
                {item.classification.reason && <div><dt>Motif</dt><dd>{item.classification.reason}</dd></div>}
              </>}
            </dl>
          </li>;
        })}
      </ol>}
      <div className="workspace-actions">
        <button className="button button-secondary" type="button" disabled={busy} onClick={() => load({ navigated: [] })}>Actualiser le journal</button>
        {page && <>
          <button className="button button-secondary" type="button" disabled={busy || !history.length} onClick={() => load({ cursor: history.at(-2), navigated: history.slice(0, -1) })}>Actions plus récentes</button>
          <button className="button button-secondary" type="button" disabled={busy || !page.nextCursor} onClick={() => page.nextCursor && load({ cursor: page.nextCursor, navigated: [...history, page.nextCursor] })}>Actions plus anciennes</button>
        </>}
      </div>
    </div>
  </SettingsBlock>;
}
