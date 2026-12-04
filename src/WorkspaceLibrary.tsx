import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { downloadFile } from './board-files';
import { SpaceGroupGrants } from './BoardGroupGrants';
import DirectoryGroups from './DirectoryGroups';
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
type Organization = { id: string; name: string; role: OrganizationRole };
type Person = { userId: string; name: string; email: string };
type OrganizationMember = Person & { role: OrganizationRole };
type SpaceMember = Person & { role: SpaceRole };
type Space = { id: string; name: string; organizationId: string; role: SpaceRole | null };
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
export type SpaceSelection = Space & { canCreate: boolean };

interface Props {
  accountId: string;
  initialOrganizationId?: string | null;
  selectedSpaceId?: string | null;
  onSelectSpace: (space: SpaceSelection | null) => void;
  onClassificationPublished?: () => void;
  onVerifyIdentity?: (button: HTMLButtonElement) => void;
}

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
  'space.created': 'Espace privé créé',
  'space.classification.default_changed': 'Défaut de classification de l’espace modifié',
  'space.member.role_changed': 'Accès à l’espace modifié',
  'space.group.role_changed': 'Accès du groupe à l’espace modifié',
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
const organizationsPath = '/api/organizations';
const nameLimit = 120;
const auditDate = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' });

class ApiError extends Error {
  constructor(readonly status: number, message: string, readonly code?: string) { super(message); }
}

async function request<T>(path: string, signal: AbortSignal, method = 'GET', body?: unknown, headers?: Record<string, string>): Promise<T> {
  const response = await fetch(path, {
    method, credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.any([signal, AbortSignal.timeout(8_000)]),
    headers: { ...headers, ...(body !== undefined && { 'Content-Type': 'application/json' }) },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });
  const data: unknown = await response.json().catch(() => null);
  if (!response.ok || (response.status !== 204 && !data)) {
    const code = data !== null && typeof data === 'object' && 'code' in data && typeof data.code === 'string' ? data.code : undefined;
    throw new ApiError(response.status, response.status < 500 && !response.ok
      ? getApiError(data, 'Cette action est indisponible.') : 'Le service des espaces est indisponible.', code);
  }
  return data as T;
}

function useCollection<T>(path: string | null, key: string, accountId: string, revision = 0) {
  const reading = useRef<AbortController | null>(null);
  const [state, setState] = useState<{ path: string; accountId: string; items: T[] | null; error: string; denied: boolean } | null>(null);
  const refresh = useCallback(() => {
    if (!path) return;
    reading.current?.abort();
    const read = new AbortController();
    reading.current = read;
    void request<Record<string, T[]>>(path, read.signal, 'GET', undefined, { 'X-MonApp-Account': accountId }).then(data => {
      if (!Array.isArray(data[key])) throw new Error('La liste est indisponible.');
      if (!read.signal.aborted) setState({ path, accountId, items: data[key], error: '', denied: false });
    }).catch((error: unknown) => {
      if (!read.signal.aborted) setState({ path, accountId, items: null,
        error: error instanceof Error ? error.message : 'La liste est indisponible.',
        denied: error instanceof ApiError && [401, 403, 404].includes(error.status),
      });
    });
  }, [path, key, accountId]);

  useEffect(() => {
    refresh();
    function onVisible() { if (!document.hidden) refresh(); }
    window.addEventListener('online', refresh);
    window.addEventListener('focus', onVisible);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      reading.current?.abort();
      window.removeEventListener('online', refresh);
      window.removeEventListener('focus', onVisible);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [refresh, revision]);

  function update(apply: (items: T[]) => T[]) {
    if (!path) return;
    reading.current?.abort();
    setState(previous => ({ path, accountId, items: apply(previous?.path === path && previous.accountId === accountId ? previous.items ?? [] : []),
      error: '', denied: false }));
  }

  const current = state?.path === path && state.accountId === accountId ? state : null;
  return { items: current?.items ?? null, error: current?.error ?? '', denied: current?.denied ?? false, refresh, update };
}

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

function NameForm({ label, button, busy, create }: { label: string; button: string; busy: boolean; create: (name: string) => Promise<boolean> }) {
  const [name, setName] = useState('');
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (name.trim() && await create(name.trim())) setName('');
  }
  return <form className="workspace-form" onSubmit={submit}>
    <label>{label}<input value={name} type="text" maxLength={nameLimit} required disabled={busy} onChange={event => setName(event.target.value)}/></label>
    <button className="button button-primary" type="submit" disabled={busy || !name.trim()}>{button}</button>
  </form>;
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
        <p id={confirm}>Retirer {removing.name} de l’organisation et de ses espaces ?</p>
        <div className="workspace-actions">
          <button ref={cancel} className="button button-secondary" type="button" disabled={action.busy} onClick={() => { setRemoving(null); opener.current?.focus(); }}>Annuler</button>
          <button className="button button-danger" type="button" disabled={action.busy} onClick={() => remove(removing)}>Confirmer le retrait</button>
        </div>
      </div>}
    </div>
  </details>;
}

function SpaceRoster({ space, accountId, directory, revision, changed }: {
  space: Space;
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
    <summary>Membres de l’espace « {space.name} »</summary>
    <div className="workspace-details-content">
      <Feedback error={roster.error} refresh={roster.refresh}/>
      <Feedback error={action.error}/>
      {!roster.items && !roster.error && <p className="workspace-help" role="status">Chargement des membres de l’espace…</p>}
      {roster.items?.length === 0 && <p className="workspace-help">Aucun membre dans cet espace.</p>}
      {!!roster.items?.length && <ul className="workspace-person-list" aria-label="Membres de l’espace">
        {roster.items.map(member => <li key={member.userId}>
          <span className="workspace-person"><strong>{member.name}</strong><span>{member.email}</span></span>
          <span className="workspace-badge">{roleLabels[member.role]}</span>
          <button className="text-button workspace-remove" type="button" aria-label={`Retirer ${member.name} de l’espace`} disabled={action.busy} onClick={() => change(member.userId)}>Retirer</button>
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
        <label>Rôle dans l’espace<select value={role} disabled={action.busy} onChange={event => setRole(event.target.value as SpaceRole)}>
          {spaceRoles.map(option => <option key={option} value={option}>{roleLabels[option]}</option>)}
        </select></label>
        <button className="button button-primary" type="submit" disabled={action.busy || !selectedPerson || role === currentRole}>{currentRole ? 'Enregistrer le rôle' : 'Ajouter à l’espace'}</button>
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
                : <div><dt>Membre</dt><dd>{person(item.subjectId)}</dd></div>)}
              {item.placement ? <>
                <div><dt>Espace précédent</dt><dd>{item.placement.previousSpaceId}</dd></div>
                <div><dt>Espace de destination</dt><dd>{item.placement.spaceId}</dd></div>
              </> : item.spaceId && <div><dt>Espace</dt><dd>{item.spaceId}</dd></div>}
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

function OrganizationPanel({ organization, accountId, selectedSpaceId, onSelectSpace, onClassificationPublished, onVerifyIdentity }: { organization: Organization } & Props) {
  const path = `${organizationsPath}/${encodeURIComponent(organization.id)}`;
  const owner = organization.role === 'owner';
  const spaces = useCollection<Space>(`${path}/spaces`, 'spaces', accountId);
  const directory = useCollection<OrganizationMember>(owner ? `${path}/members` : null, 'members', accountId);
  const action = useAction();
  const [creating, setCreating] = useState(false);
  const [rosterRevision, setRosterRevision] = useState(0);
  const [catalogRevision, setCatalogRevision] = useState(0);
  const previous = useRef<SpaceSelection | null>(null);
  const selected = spaces.items?.find(space => space.id === selectedSpaceId);
  const organizationSettingsRequest = useCallback(<T,>(requestPath: string, signal = AbortSignal.timeout(8_000), method?: string, body?: unknown) =>
    request<T>(requestPath, signal, method, body, { 'X-MonApp-Account': accountId }), [accountId]);
  const report = useCallback((space: Space | null) => {
    previous.current = space && { ...space, canCreate: owner || space.role === 'editor' };
    onSelectSpace(previous.current);
  }, [onSelectSpace, owner]);

  useEffect(() => {
    if (!selectedSpaceId) { previous.current = null; return; }
    if (!selected && (spaces.items || spaces.denied)) { report(null); return; }
    if (selected && (previous.current?.id !== selected.id || previous.current.role !== selected.role ||
      previous.current.canCreate !== (owner || selected.role === 'editor') || previous.current.name !== selected.name)) report(selected);
  }, [owner, report, selectedSpaceId, selected, spaces.items, spaces.denied]);

  return <div className="workspace-organization-panel">
    <div className="workspace-space-heading"><h3>Espaces privés</h3>
      {owner && <button type="button" className="text-button" aria-expanded={creating} onClick={() => setCreating(!creating)}>Créer un espace</button>}
    </div>
    {creating && owner && <NameForm label="Nom de l’espace" button="Créer l’espace privé" busy={action.busy} create={name => action.run(
      signal => request<{ space: Space }>(`${path}/spaces`, signal, 'POST', { name }, { 'X-MonApp-Account': accountId }),
      ({ space }) => {
        spaces.update(items => [...items, space]);
        spaces.refresh();
        setCreating(false);
        report(space);
      },
    )}/>}
    <Feedback error={action.error}/>
    <Feedback error={spaces.error} refresh={spaces.refresh}/>
    {!spaces.items && !spaces.error && <p className="workspace-help" role="status">Chargement des espaces…</p>}
    {spaces.items?.length === 0 && <p className="workspace-help">Aucun espace privé accessible.</p>}
    {!!spaces.items?.length && <ul className="workspace-spaces" aria-label="Espaces privés de l’organisation">
      {spaces.items.map(space => <li key={space.id}>
        <button type="button" className="workspace-space" aria-pressed={selectedSpaceId === space.id} aria-label={space.name} onClick={() => report(space)}>
          <strong>{space.name}</strong><span>{space.role ? roleLabels[space.role] : 'Gestion'}</span>
        </button>
      </li>)}
    </ul>}
    {owner && <>
      <Feedback error={directory.error} refresh={directory.refresh}/>
      <OrganizationDirectory path={path} accountId={accountId} members={directory.items} refresh={directory.refresh} removed={userId => {
        directory.update(items => items.filter(member => member.userId !== userId));
        directory.refresh();
        setRosterRevision(value => value + 1);
      }}/>
      {selected && <SpaceRoster key={selected.id} space={selected} accountId={accountId} directory={directory.items} revision={rosterRevision} changed={spaces.refresh}/>}
      {selected && <SpaceGroupGrants spaceId={selected.id} accountId={accountId}/>}
      {selected && <SpaceClassificationDefault key={`${accountId}:${selected.id}`}
        path={`/api/spaces/${encodeURIComponent(selected.id)}/classification-default`} catalogRevision={catalogRevision} request={organizationSettingsRequest}/>}
      <DirectoryGroups organizationId={organization.id} accountId={accountId}/>
      <OrganizationSsoPreflight key={`${accountId}:${organization.id}`}
        path={`${path}/sso/preflight`} request={organizationSettingsRequest} onVerifyIdentity={onVerifyIdentity}/>
      <OrganizationActivityAudience key={`audience:${accountId}:${organization.id}`} path={`${path}/activity-audience-policy`} request={organizationSettingsRequest}/>
      <OrganizationVisitorLinkPolicy key={`visitor-links:${accountId}:${organization.id}`}
        path={`${path}/visitor-link-policy`} catalogRevision={catalogRevision} request={organizationSettingsRequest}/>
      <OrganizationClassification key={`classification:${accountId}`} path={`${path}/classification`} onPublished={() => {
        setCatalogRevision(value => value + 1);
        onClassificationPublished?.();
      }} request={organizationSettingsRequest}/>
      <OrganizationDiscovery key={`discovery:${accountId}`} path={`${path}/data-discovery`} catalogRevision={catalogRevision} request={organizationSettingsRequest}/>
      <OrganizationClassificationAutomation key={`classification-automation:${accountId}`} path={`${path}/classification/automation`} request={organizationSettingsRequest}/>
      <OrganizationRetention key={`retention:${accountId}:${organization.id}`} path={`${path}/retention`}
        request={organizationSettingsRequest} onVerifyIdentity={onVerifyIdentity}/>
      <OrganizationAudit key={`audit:${accountId}`} path={path} accountId={accountId} members={directory.items}/>
    </>}
  </div>;
}

export default function WorkspaceLibrary({ accountId, initialOrganizationId, selectedSpaceId, onSelectSpace, onClassificationPublished, onVerifyIdentity }: Props) {
  const title = useId();
  const organizations = useCollection<Organization>(organizationsPath, 'organizations', accountId);
  const action = useAction();
  const [organizationId, setOrganizationId] = useState(initialOrganizationId ?? '');
  const origin = useRef(initialOrganizationId);
  const [creating, setCreating] = useState(false);
  const organization = organizations.items?.find(item => item.id === organizationId);

  useEffect(() => {
    if (origin.current === initialOrganizationId) return;
    origin.current = initialOrganizationId;
    setOrganizationId(initialOrganizationId ?? '');
    organizations.refresh();
  }, [initialOrganizationId, organizations.refresh]);

  useEffect(() => {
    if (organizationId && !organization && (organizations.items || organizations.denied)) {
      setOrganizationId('');
      if (selectedSpaceId) onSelectSpace(null);
    }
  }, [organizationId, organization, organizations.items, organizations.denied, selectedSpaceId, onSelectSpace]);

  return <section className="workspace-library" aria-labelledby={title}>
    <div className="workspace-library-heading"><h2 id={title}>Espaces de travail</h2>
      <button type="button" className="button button-secondary" aria-pressed={!selectedSpaceId} onClick={() => onSelectSpace(null)}>Tableaux personnels et partagés</button>
    </div>
    <div className="workspace-form workspace-organization-switch">
      <label>Organisation<select value={organization?.id ?? ''} disabled={action.busy} onChange={event => {
        setOrganizationId(event.target.value);
        if (selectedSpaceId) onSelectSpace(null);
      }}>
        <option value="">Choisir une organisation</option>
        {organizations.items?.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select></label>
      <button type="button" className="button button-secondary" aria-expanded={creating} disabled={action.busy} onClick={() => setCreating(!creating)}>Créer une organisation</button>
    </div>
    <Feedback error={organizations.error} refresh={organizations.refresh}/>
    <Feedback error={action.error}/>
    {!organizations.items && !organizations.error && <p className="workspace-help" role="status">Chargement des organisations…</p>}
    {creating && <NameForm label="Nom de l’organisation" button="Enregistrer l’organisation" busy={action.busy} create={name => action.run(
      signal => request<{ organization: Organization }>(organizationsPath, signal, 'POST', { name }),
      ({ organization: created }) => {
        organizations.update(items => [...items, created]);
        organizations.refresh();
        setOrganizationId(created.id);
        setCreating(false);
        if (selectedSpaceId) onSelectSpace(null);
      },
    )}/>}
    {organization && <OrganizationPanel key={organization.id} organization={organization} accountId={accountId} selectedSpaceId={selectedSpaceId}
      onSelectSpace={onSelectSpace} onClassificationPublished={onClassificationPublished} onVerifyIdentity={onVerifyIdentity}/>}
  </section>;
}
