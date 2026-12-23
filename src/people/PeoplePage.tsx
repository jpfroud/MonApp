import { ArrowLeft, Download, Search, UserPlus } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { errorText } from '../error-text';
import { foldText } from '../home/home-data';
import type { ApiRequest, BoardSummary, Member } from '../model';
import { directRole, grantedRoles, roleRights, type AccessRight, type GrantedRole } from '../sharing/access';
import { InviteForm } from '../sharing/InviteForm';
import { useInvitations } from '../sharing/invitations';
import { PendingInvitations } from '../sharing/PendingInvitations';
import { useGeneralAccess } from '../sharing/use-general-access';
import { Avatar, Dialog } from '../ui';
import { mayDownload, ownerOnly, peopleCsv, rightLabel, stateLabel, typeLabel, type BoardPerson } from './people-csv';
import '../sharing/sharing.css';
import '../admin/admin.css';
import './people.css';

type Kind = 'all' | 'member' | 'guest';
type Change = { people: readonly BoardPerson[]; right: AccessRight | 'remove' };
type Loaded = { board: BoardSummary; people: BoardPerson[]; directGrants: boolean; facilitation: boolean };
const dayFormat = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const day = (value: string | null) => value ? dayFormat.format(new Date(`${value}T00:00:00Z`)) : 'Aucune';
const count = (value: number, one: string, many: string) => `${value} ${value < 2 ? one : many}`;
/** Le droit donné à la personne elle-même : lui seul se change ici, celui d’un salon ou d’un groupe se règle là-bas. */
const changeable = (person: BoardPerson) => person.role !== 'owner' && directRole(person as Member) !== null;

/** « Gérer les personnes », page entière du propriétaire : chercher, filtrer, changer ou retirer plusieurs accès, exporter. */
export default function PeoplePage({ boardId, accountId, request, openBoard }: { boardId: string; accountId: string; request: ApiRequest; openBoard: () => void }) {
  const [data, setData] = useState<Loaded | null>(null);
  const [failure, setFailure] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<Kind>('all');
  const [tab, setTab] = useState<'people' | 'invitations'>('people');
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const [change, setChange] = useState<Change | null>(null);
  const [restrict, setRestrict] = useState(false);
  const [inviting, setInviting] = useState<HTMLButtonElement | null>(null);
  const [busy, setBusy] = useState(false);
  const reading = useRef<AbortController | null>(null);
  const invitations = useInvitations({ boardId, accountId, request, enabled: data !== null });
  const general = useGeneralAccess({ boardId, accountId, request, supported: data !== null });
  const path = `/boards/${encodeURIComponent(boardId)}`;
  const headers = useMemo(() => ({ 'X-MonApp-Account': accountId }), [accountId]);

  const load = useCallback(async () => {
    reading.current?.abort();
    const controller = new AbortController();
    reading.current = controller;
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]);
    try {
      const [{ people }, about] = await Promise.all([request<{ people: BoardPerson[] }>(`${path}/people`, 'GET', undefined, signal, headers),
        request<{ board: BoardSummary; directGrants?: boolean; facilitation?: boolean }>(`${path}?metadata=1&members=0`, 'GET', undefined, signal, headers)]);
      if (controller.signal.aborted) return;
      setData({ board: about.board, people, directGrants: about.directGrants === true, facilitation: about.facilitation === true });
      setFailure('');
    } catch (reason) {
      if (controller.signal.aborted) return;
      setData(null);
      setFailure(errorText(reason));
    }
  }, [headers, path, request]);
  useEffect(() => { void load(); return () => reading.current?.abort(); }, [load]);

  const back = <button type="button" className="button button-secondary people-back" onClick={openBoard}><ArrowLeft size={16} aria-hidden="true"/> Ouvrir le tableau</button>;
  if (!data) return <>{back}{failure ? <div className="error-banner" role="alert">{failure} <button type="button" className="text-button" onClick={() => void load()}>Réessayer</button></div>
    : <p className="muted" role="status">Chargement des personnes…</p>}</>;

  const { board, people } = data;
  const text = foldText(query.trim());
  const found = people.filter(person => !text || foldText(`${person.name} ${person.email}`).includes(text));
  const shown = found.filter(person => kind === 'all' || person.type === kind);
  // Seules les lignes visibles comptent : un filtre ne cache jamais une personne sur le point de perdre son accès.
  const chosen = shown.filter(person => ticked.has(person.userId) && changeable(person));
  const mayTick = shown.filter(changeable);
  const entry = general.state?.general?.active ? general.state.general.role : null;
  const regains = (right: Change['right']) => entry !== null && right !== 'facilitator' && (right === 'remove' || grantedRoles.indexOf(right) > grantedRoles.indexOf(entry));
  const rights: [AccessRight, string][] = [...(data.facilitation ? [['facilitator', 'Peut animer'] as [AccessRight, string]] : []), ...grantedRoles.map(role => [role, roleRights[role]] as [AccessRight, string])];

  async function apply(person: BoardPerson, right: Change['right'], close: boolean) {
    const send = (address: string, method: string, body?: unknown) => request(address, method, body, AbortSignal.timeout(8000), headers);
    if (right === 'remove') return void await send(`${path}/share?email=${encodeURIComponent(person.email)}${close ? '&restrict=1' : ''}`, 'DELETE');
    const facilitators = `${path}/facilitators/${encodeURIComponent(person.userId)}`;
    const granted = directRole(person as Member) as GrantedRole;
    const setRole = (role: GrantedRole) => send(`${path}/share`, 'PATCH', { userId: person.userId, role, expectedRole: granted, ...(close && { restrict: true }) });
    // Le droit de modifier vient avant l’animation ; un moindre droit la retire du même coup.
    if (right === 'facilitator') {
      if (person.role !== 'editor') await setRole('editor');
      if (!person.facilitator) await send(facilitators, 'PUT', { facilitator: true });
    } else {
      if (right === 'editor' && person.facilitator) await send(facilitators, 'PUT', { facilitator: false });
      if (right !== granted) await setRole(right);
    }
  }
  /** Une personne à la fois : ce qui a réussi reste fait, et la page dit qui a été refusé. */
  async function run({ people: targets, right }: Change, close = false) {
    if (busy) return;
    setBusy(true); setError(''); setNotice('');
    const refused: string[] = [];
    for (const person of targets) {
      try { await apply(person, right, close); } catch (reason) { refused.push(`${person.name} : ${errorText(reason)}`); }
    }
    const done = targets.length - refused.length;
    setChange(null); setRestrict(false); setTicked(new Set());
    if (done) setNotice(right === 'remove' ? `${count(done, 'accès retiré', 'accès retirés')}.` : `${count(done, 'droit modifié', 'droits modifiés')}.`);
    if (refused.length) setError(refused.join(' '));
    await load();
    if (close) general.refresh();
    setBusy(false);
  }
  /** Retirer se confirme ; donner un droit que l’accès général rendrait aussitôt aussi. */
  const ask = (next: Change) => { setNotice(''); setError(''); if (next.right === 'remove' || regains(next.right)) setChange(next); else void run(next); };
  function download() {
    const address = URL.createObjectURL(new Blob([peopleCsv(shown)], { type: 'text/csv;charset=utf-8' }));
    Object.assign(document.createElement('a'), { href: address, download: `Personnes - ${board.name.replace(/[\\/:*?"<>|]/gu, ' ')}.csv` }).click();
    setTimeout(() => URL.revokeObjectURL(address), 1000);
  }
  const tick = (userId: string) => setTicked(current => { const next = new Set(current); if (!next.delete(userId)) next.add(userId); return next; });
  const filters: [Kind, string][] = [['all', 'Tous'], ['member', 'Membres'], ['guest', 'Invités']];

  return <div className="people-page">
    {back}
    <div className="admin-tabs" role="group" aria-label="Personnes et invitations">
      <button type="button" aria-pressed={tab === 'people'} aria-selected={tab === 'people'} onClick={() => setTab('people')}>Personnes ({people.length})</button>
      <button type="button" aria-pressed={tab === 'invitations'} aria-selected={tab === 'invitations'} onClick={() => setTab('invitations')}>Invitations en attente ({invitations.invitations.length})</button>
    </div>
    <div className="admin-toolbar">
      {tab === 'people' && <label className="admin-search"><Search size={17} aria-hidden="true"/><input type="search" value={query} aria-label="Rechercher une personne" placeholder="Nom ou adresse" autoComplete="off" onChange={event => setQuery(event.currentTarget.value)}/></label>}
      {tab === 'people' && <button type="button" className="button button-secondary" onClick={download}><Download size={16} aria-hidden="true"/> Exporter en CSV</button>}
      <button type="button" className="button button-primary" onClick={event => { setNotice(''); setInviting(event.currentTarget); }}><UserPlus size={16} aria-hidden="true"/> Inviter</button>
    </div>
    {notice && <p className="field-hint" role="status">{notice}</p>}
    {error && <p className="form-error" role="alert">{error}</p>}
    {tab === 'invitations' ? invitations.invitations.length || invitations.failed ? <PendingInvitations state={invitations} boardName={board.name} notify={setNotice}/> : <p className="admin-empty">Aucune invitation en attente.</p> : <>
      <div className="home-chips" role="group" aria-label="Filtrer les personnes">{filters.map(([value, label]) => <button key={value} type="button" aria-pressed={kind === value} onClick={() => setKind(value)}>
        {label} ({value === 'all' ? found.length : found.filter(person => person.type === value).length})</button>)}</div>
      {chosen.length > 0 && <div className="admin-selection" role="group" aria-label="Personnes choisies"><span aria-live="polite">{count(chosen.length, 'personne choisie', 'personnes choisies')}</span>
        <label className="library-select"><span className="sr-only">Droit des personnes choisies</span><select value="" disabled={busy} onChange={event => ask({ people: chosen, right: event.currentTarget.value as AccessRight })}>
          <option value="" disabled>Changer le droit…</option>{rights.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        <button type="button" className="button button-danger" disabled={busy} onClick={() => ask({ people: chosen, right: 'remove' })}>Retirer l’accès</button></div>}
      {!shown.length ? <p className="admin-empty">Personne ne correspond.</p> : <div className="people-scroll"><table className="admin-table people-table" aria-label="Personnes ayant accès">
        <thead><tr>
          <th scope="col"><input type="checkbox" aria-label="Choisir toutes les personnes affichées" disabled={!mayTick.length} checked={mayTick.length > 0 && chosen.length === mayTick.length}
            onChange={event => setTicked(new Set(event.currentTarget.checked ? mayTick.map(({ userId }) => userId) : []))}/></th>
          {['Nom', 'Type', 'État', 'Dernière modification', 'Droit', 'Télécharger', 'Dupliquer', 'Inviter'].map(label => <th key={label} scope="col">{label}</th>)}</tr></thead>
        <tbody>{shown.map(person => <tr key={person.userId}>
          <td>{changeable(person) && <input type="checkbox" aria-label={`Choisir ${person.name}`} checked={ticked.has(person.userId)} onChange={() => tick(person.userId)}/>}</td>
          <th scope="row"><span className="people-name"><Avatar name={person.name} small decorative/><span><strong>{person.name}{person.userId === accountId && ' (vous)'}</strong><small>{person.email}</small></span></span></th>
          <td data-label="Type">{typeLabel(person)}</td><td data-label="État">{stateLabel(person)}</td><td data-label="Dernière modification">{day(person.lastEdit)}</td>
          <td data-label="Droit">{changeable(person) ? <select aria-label={`Droit de ${person.name}`} disabled={busy} value={person.facilitator ? 'facilitator' : directRole(person as Member) ?? person.role}
            onChange={event => ask({ people: [person], right: event.currentTarget.value as AccessRight | 'remove' })}>
            {rights.map(([value, label]) => <option key={value} value={value}>{label}</option>)}<option value="remove">Retirer l’accès</option></select>
            : <>{rightLabel(person)}{person.role !== 'owner' && <small>Par un salon ou un groupe</small>}</>}</td>
          <td data-label="Télécharger">{mayDownload(person)}</td><td data-label="Dupliquer">{ownerOnly(person)}</td><td data-label="Inviter">{ownerOnly(person)}</td>
        </tr>)}</tbody></table></div>}
    </>}
    {change && <Dialog title={change.right === 'remove' ? 'Retirer l’accès' : 'Baisser le droit'} dismissible={!busy} onClose={() => { setChange(null); setRestrict(false); }}>
      <p>{change.right === 'remove' ? 'Ces personnes n’ouvriront plus le tableau :' : `« ${roleRights[change.right as GrantedRole]} » pour :`}</p>
      <ul className="admin-chosen">{change.people.map(({ userId, name, email }) => <li key={userId}>{name} <small>{email}</small></li>)}</ul>
      {regains(change.right) && <label className="checkbox-field"><input type="checkbox" checked={restrict} onChange={event => setRestrict(event.currentTarget.checked)}/>
        Repasser aussi l’accès général à « Restreint » : sinon, elles retrouveront « {entry && roleRights[entry]} » en rouvrant le lien.</label>}
      <div className="dialog-actions"><button type="button" className="button button-secondary" disabled={busy} onClick={() => { setChange(null); setRestrict(false); }}>Annuler</button>
        <button type="button" className="button button-danger" disabled={busy} onClick={() => void run(change, restrict)}>{busy ? 'Enregistrement…' : change.right === 'remove' ? 'Retirer l’accès' : 'Baisser le droit'}</button></div>
    </Dialog>}
    {inviting && <Dialog title={`Inviter dans « ${board.name} »`} restoreFocus={inviting} onClose={() => setInviting(null)}><div className="share-dialog">
      <InviteForm boardId={boardId} accountId={accountId} request={request} directGrants={data.directGrants} workspace={Boolean(board.organizationId)} members={people as unknown as Member[]} invitations={invitations}
        onMembers={() => void load()} onPrepared={() => {}} notify={setNotice}/>
      {notice && <p className="field-hint" role="status">{notice}</p>}
      <PendingInvitations state={invitations} boardName={board.name} notify={setNotice}/>
    </div></Dialog>}
  </div>;
}
