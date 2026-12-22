import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { downloadFile } from './board-files';
import { SpaceGroupGrants } from './BoardGroupGrants';
import DirectoryGroups from './DirectoryGroups';
import { ApiError, organizationsPath, request, useCollection } from './home/workspace-api';
import type { Organization, Room, RoomRecord } from './home/home-data';
import { getApiError } from './model';
import type { ClassificationAudit } from './board-classification';
import OrganizationActivityAudience from './OrganizationActivityAudience';
import OrganizationClassification from './OrganizationClassification';
import OrganizationClassificationAutomation from './OrganizationClassificationAutomation';
import OrganizationDiscovery from './OrganizationDiscovery';
import OrganizationRetention from './OrganizationRetention';
import OrganizationSsoPreflight from './OrganizationSsoPreflight';
import OrganizationVisitorLinkPolicy from './OrganizationVisitorLinkPolicy';
import OrganizationAuditFilters, { appendAuditFilters, emptyAuditFilters, type AuditFilters } from './OrganizationAuditFilters';
import SpaceClassificationDefault from './SpaceClassificationDefault';
import './workspace-library.css';

const spaceRoles = ['viewer', 'commenter', 'editor'] as const;
type SpaceRole = typeof spaceRoles[number];
type OrganizationRole = 'owner' | 'member';
type Person = { userId: string; name: string; email: string };
type OrganizationMember = Person & { role: OrganizationRole };
type SpaceMember = Person & { role: SpaceRole };
type Invitation = { token: string; expiresAt: string };
type AuditRole = SpaceRole | OrganizationRole;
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

const roleLabels: Record<SpaceRole | OrganizationRole, string> = {
  viewer: 'Lecteur', commenter: 'Commentateur', editor: 'Éditeur', owner: 'Propriétaire', member: 'Membre',
};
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
  'board.version.renamed': 'Version d’un tableau renommée',
  'board.version.deleted': 'Version supprimée d’un tableau',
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
  'board.invite.cancelled': 'Invitation au tableau annulée',
  'board.member.role_changed': 'Accès au tableau modifié',
};
const auditDate = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' });

function useAction() {
  const lifetime = useRef<AbortController | null>(null);
  const working = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    lifetime.current = controller;
    return () => { controller.abort(); lifetime.current = null; };
  }, []);

  async function run<T>(work: (signal: AbortSignal) => Promise<T>, done: (result: T) => void) {
    const signal = lifetime.current?.signal;
    if (!signal || working.current) return false;
    working.current = true;
    setBusy(true);
    setError('');
    try {
      const result = await work(signal);
      if (signal.aborted) return false;
      done(result);
      return true;
    } catch (failure) {
      if (!signal.aborted) setError(failure instanceof ApiError ? failure.message : 'La réponse du serveur est indisponible.');
      return false;
    } finally {
      working.current = false;
      if (!signal.aborted) setBusy(false);
    }
  }

  return { run, busy, error };
}

function Feedback({ error, refresh }: { error: string; refresh?: () => void }) {
  return error ? <p className="workspace-error" role="alert">{error}{refresh && <> <button type="button" className="text-button" onClick={refresh}>Réessayer</button></>}</p> : null;
}

function invitationLink(token: string) {
  const url = new URL(window.location.href);
  url.search = '';
  url.hash = new URLSearchParams({ 'organization-invite': token }).toString();
  return url.href;
}

function OrganizationDirectory({ path, accountId, members, refresh, removed }: {
  path: string;
  accountId: string;
  members: OrganizationMember[] | null;
  refresh: () => void;
  removed: (userId: string) => void;
}) {
  const action = useAction();
  const [invitation, setInvitation] = useState<Invitation | null>(null);
  const [copyStatus, setCopyStatus] = useState('');
  const [removing, setRemoving] = useState<OrganizationMember | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const opener = useRef<HTMLButtonElement | null>(null);
  const confirm = useId();
  const link = invitation ? invitationLink(invitation.token) : '';

  useEffect(() => { if (removing) cancel.current?.focus(); }, [removing]);

  async function copyLink() {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      setCopyStatus('Lien copié.');
    } catch {
      input.current?.focus();
      input.current?.select();
      setCopyStatus('Le lien est sélectionné. Copiez-le depuis le champ.');
    }
  }

  function remove(member: OrganizationMember) {
    void action.run(signal => request(`${path}/members/${encodeURIComponent(member.userId)}`, signal, 'DELETE', undefined, { 'X-MonApp-Account': accountId }), () => {
      setRemoving(null);
      removed(member.userId);
    });
  }

  return <details className="workspace-details">
    <summary>Membres et invitations</summary>
    <div className="workspace-details-content">
      <button className="button button-secondary workspace-fit" type="button" disabled={action.busy} onClick={() => void action.run(
        signal => request<Invitation>(`${path}/invites`, signal, 'POST', {}, { 'X-MonApp-Account': accountId }),
        result => { setInvitation(result); setCopyStatus(''); },
      )}>Créer un lien d’invitation</button>
      {invitation && <div className="workspace-invitation">
        <div className="workspace-form">
          <label>Lien d’invitation à usage unique<input ref={input} value={link} readOnly onFocus={event => event.currentTarget.select()}/></label>
          <button className="button button-secondary" type="button" onClick={() => void copyLink()}>Copier le lien</button>
        </div>
        <p className="workspace-help">Valable jusqu’au <time dateTime={invitation.expiresAt}>{new Date(invitation.expiresAt).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })}</time></p>
        <p className="workspace-help workspace-status" role="status">{copyStatus}</p>
      </div>}
      <Feedback error={action.error}/>
      {!members && <button className="text-button workspace-fit" type="button" onClick={refresh}>Actualiser la liste des membres</button>}
      {members && <ul className="workspace-person-list" aria-label="Membres de l’organisation">
        {members.map(member => <li key={member.userId}>
          <span className="workspace-person"><strong>{member.name}</strong><span>{member.email}</span></span>
          <span className="workspace-badge">{roleLabels[member.role]}</span>
          {member.role !== 'owner' && <button className="text-button workspace-remove" type="button" aria-label={`Retirer ${member.name} de l’organisation`} disabled={action.busy} onClick={event => {
            opener.current = event.currentTarget;
            setRemoving(member);
          }}>Retirer</button>}
        </li>)}
      </ul>}
      {removing && <div className="workspace-confirmation" role="group" aria-labelledby={confirm}>
        <p id={confirm}>Retirer {removing.name} de l’organisation et de ses salons ?</p>
        <div className="workspace-actions">
          <button ref={cancel} className="button button-secondary" type="button" disabled={action.busy} onClick={() => { setRemoving(null); opener.current?.focus(); }}>Annuler</button>
          <button className="button button-danger" type="button" disabled={action.busy} onClick={() => remove(removing)}>Confirmer le retrait</button>
        </div>
      </div>}
    </div>
  </details>;
}

function SpaceRoster({ space, accountId, directory, revision, changed }: {
  space: RoomRecord;
  accountId: string;
  directory: OrganizationMember[] | null;
  revision: number;
  changed: () => void;
}) {
  const path = `/api/spaces/${encodeURIComponent(space.id)}/members`;
  const roster = useCollection<SpaceMember>(path, 'members', accountId, revision);
  const action = useAction();
  const [personId, setPersonId] = useState('');
  const [role, setRole] = useState<SpaceRole>('viewer');
  const selectedPerson = directory?.find(person => person.userId === personId);
  const currentRole = roster.items?.find(member => member.userId === personId)?.role;

  function change(userId: string, targetRole?: SpaceRole) {
    void action.run(signal => request<{ members: SpaceMember[] }>(`${path}/${encodeURIComponent(userId)}`, signal,
      targetRole ? 'PUT' : 'DELETE', targetRole ? { role: targetRole } : undefined, { 'X-MonApp-Account': accountId }), result => {
      roster.update(() => result.members);
      roster.refresh();
      changed();
    });
  }

  return <details className="workspace-details">
    <summary>Membres du salon « {space.name} »</summary>
    <div className="workspace-details-content">
      <Feedback error={roster.error} refresh={roster.refresh}/>
      <Feedback error={action.error}/>
      {!roster.items && !roster.error && <p className="workspace-help" role="status">Chargement des membres du salon…</p>}
      {roster.items?.length === 0 && <p className="workspace-help">Aucun membre dans ce salon.</p>}
      {!!roster.items?.length && <ul className="workspace-person-list" aria-label="Membres du salon">
        {roster.items.map(member => <li key={member.userId}>
          <span className="workspace-person"><strong>{member.name}</strong><span>{member.email}</span></span>
          <span className="workspace-badge">{roleLabels[member.role]}</span>
          <button className="text-button workspace-remove" type="button" aria-label={`Retirer ${member.name} du salon`} disabled={action.busy} onClick={() => change(member.userId)}>Retirer</button>
        </li>)}
      </ul>}
      {directory && roster.items && <form className="workspace-form workspace-roster-form" onSubmit={event => {
        event.preventDefault();
        if (selectedPerson && role !== currentRole) change(selectedPerson.userId, role);
      }}>
        <label>Membre de l’organisation<select value={selectedPerson?.userId ?? ''} disabled={action.busy} required onChange={event => {
          const userId = event.target.value;
          setPersonId(userId);
          setRole(roster.items?.find(member => member.userId === userId)?.role ?? 'viewer');
        }}>
          <option value="" disabled>Choisir un membre</option>
          {directory.map(person => <option key={person.userId} value={person.userId}>{person.name} · {person.email}</option>)}
        </select></label>
        <label>Rôle dans le salon<select value={role} disabled={action.busy} onChange={event => setRole(event.target.value as SpaceRole)}>
          {spaceRoles.map(option => <option key={option} value={option}>{roleLabels[option]}</option>)}
        </select></label>
        <button className="button button-primary" type="submit" disabled={action.busy || !selectedPerson || role === currentRole}>{currentRole ? 'Enregistrer le rôle' : 'Ajouter au salon'}</button>
      </form>}
    </div>
  </details>;
}

function OrganizationAudit({ path, accountId, members }: { path: string; accountId: string; members: OrganizationMember[] | null }) {
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState<AuditPage | null>(null);
  const [history, setHistory] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [filters, setFilters] = useState<AuditFilters>(emptyAuditFilters);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState('');
  const reading = useRef<AbortController | null>(null);
  const downloading = useRef<AbortController | null>(null);
  const details = useRef<HTMLDetailsElement>(null);
  const list = useRef<HTMLOListElement>(null);
  const cursor = history.at(-1);
  const names = new Map(members?.map(member => [member.userId, member.name]));
  const person = (id: string) => names.get(id) ?? id;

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
      if (!controller.signal.aborted && downloading.current === controller && details.current?.open) {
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
    if (!open) return;
    load();
    return () => reading.current?.abort();
  }, [load, open]);

  useLayoutEffect(() => () => {
    downloading.current?.abort();
    downloading.current = null;
  }, [accountId, path]);

  useEffect(() => {
    if (!open) return;
    function revalidate() { if (!document.hidden) load({ cursor }); }
    document.addEventListener('visibilitychange', revalidate);
    window.addEventListener('focus', revalidate);
    return () => {
      document.removeEventListener('visibilitychange', revalidate);
      window.removeEventListener('focus', revalidate);
    };
  }, [cursor, load, open]);

  return <details ref={details} className="workspace-details" onToggle={event => {
    setOpen(event.currentTarget.open);
    if (!event.currentTarget.open) {
      reading.current?.abort();
      downloading.current?.abort();
      downloading.current = null;
      setPage(null);
      setHistory([]);
      setError('');
      setBusy(false);
      setExportError('');
      setExporting(false);
    }
  }}>
    <summary>Journal d’audit</summary>
    {open && <div className="workspace-details-content">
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
                : item.type.startsWith('board.version.') ? <div><dt>Version</dt><dd>{item.subjectId.slice(0, 8)}</dd></div>
                : <div><dt>Membre</dt><dd>{person(item.subjectId)}</dd></div>)}
              {item.placement ? <>
                <div><dt>Salon précédent</dt><dd>{item.placement.previousSpaceId}</dd></div>
                <div><dt>Salon de destination</dt><dd>{item.placement.spaceId}</dd></div>
              </> : item.spaceId && <div><dt>Salon</dt><dd>{item.spaceId}</dd></div>}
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
    </div>}
  </details>;
}

const accountRequest = (accountId: string) => <T,>(path: string, signal = AbortSignal.timeout(8_000), method?: string, body?: unknown) =>
  request<T>(path, signal, method, body, { 'X-MonApp-Account': accountId });

/** Accès et réglages d’un salon, réservés au propriétaire de l’organisation. */
export function RoomAdministration({ room, accountId, refreshRooms }: { room: Room; accountId: string; refreshRooms: () => void }) {
  const directory = useCollection<OrganizationMember>(`${organizationsPath}/${encodeURIComponent(room.organizationId)}/members`, 'members', accountId);
  const settingsRequest = useMemo(() => accountRequest(accountId), [accountId]);
  return <section className="workspace-panel" aria-label="Accès et réglages du salon">
    <Feedback error={directory.error} refresh={directory.refresh}/>
    <SpaceRoster space={room} accountId={accountId} directory={directory.items} revision={0} changed={refreshRooms}/>
    <SpaceGroupGrants spaceId={room.id} accountId={accountId}/>
    <SpaceClassificationDefault key={`${accountId}:${room.id}`}
      path={`/api/spaces/${encodeURIComponent(room.id)}/classification-default`} catalogRevision={0} request={settingsRequest}/>
  </section>;
}

/** Réglages d’une organisation, réservés à son propriétaire. */
export default function OrganizationAdministration({ organization, accountId, onClassificationPublished, onVerifyIdentity }: {
  organization: Organization; accountId: string; onClassificationPublished?: () => void; onVerifyIdentity?: (button: HTMLButtonElement) => void;
}) {
  const path = `${organizationsPath}/${encodeURIComponent(organization.id)}`;
  const directory = useCollection<OrganizationMember>(`${path}/members`, 'members', accountId);
  const [catalogRevision, setCatalogRevision] = useState(0);
  const settingsRequest = useMemo(() => accountRequest(accountId), [accountId]);
  return <section className="workspace-panel" aria-label={`Réglages de ${organization.name}`}>
    <Feedback error={directory.error} refresh={directory.refresh}/>
    <OrganizationDirectory path={path} accountId={accountId} members={directory.items} refresh={directory.refresh} removed={userId => {
      directory.update(items => items.filter(member => member.userId !== userId));
      directory.refresh();
    }}/>
    <DirectoryGroups organizationId={organization.id} accountId={accountId}/>
    <OrganizationSsoPreflight key={`${accountId}:${organization.id}`}
      path={`${path}/sso/preflight`} request={settingsRequest} onVerifyIdentity={onVerifyIdentity}/>
    <OrganizationActivityAudience key={`audience:${accountId}:${organization.id}`} path={`${path}/activity-audience-policy`} request={settingsRequest}/>
    <OrganizationVisitorLinkPolicy key={`visitor-links:${accountId}:${organization.id}`}
      path={`${path}/visitor-link-policy`} catalogRevision={catalogRevision} request={settingsRequest}/>
    <OrganizationClassification key={`classification:${accountId}`} path={`${path}/classification`} onPublished={() => {
      setCatalogRevision(value => value + 1);
      onClassificationPublished?.();
    }} request={settingsRequest}/>
    <OrganizationDiscovery key={`discovery:${accountId}`} path={`${path}/data-discovery`} catalogRevision={catalogRevision} request={settingsRequest}/>
    <OrganizationClassificationAutomation key={`classification-automation:${accountId}`} path={`${path}/classification/automation`} request={settingsRequest}/>
    <OrganizationRetention key={`retention:${accountId}:${organization.id}`} path={`${path}/retention`}
      request={settingsRequest} onVerifyIdentity={onVerifyIdentity}/>
    <OrganizationAudit key={`audit:${accountId}`} path={path} accountId={accountId} members={directory.items}/>
  </section>;
}
