import { ArrowLeft, Download, Search, UserPlus } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { personHref } from '../admin/admin-place';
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
import { locale, plural, t, tc } from '../i18n/text.ts';

type Kind = 'all' | 'member' | 'guest';
/** `entry` : droit que l’accès général rendrait aussitôt, relu juste avant de confirmer ; `unknown` si la lecture a échoué. */
type Change = { people: readonly BoardPerson[]; right: AccessRight | 'remove'; entry: GrantedRole | 'unknown' | null };
type Loaded = { board: BoardSummary; people: BoardPerson[]; directGrants: boolean; facilitation: boolean };
const dayFormat = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const day = (value: string | null) => value ? dayFormat.format(new Date(`${value}T00:00:00Z`)) : t('Aucune');
/** Le droit donné à la personne elle-même : lui seul se change ici, celui d’un salon ou d’un groupe se règle là-bas. */
const changeable = (person: BoardPerson) => person.role !== 'owner' && directRole(person as Member) !== null;

/** Droit gardé par un salon ou un groupe, le plus large des deux ; `grantedRoles` va du plus large au moindre. */
const keptRole = ({ inheritedRole, groupRole }: BoardPerson) => grantedRoles.find(role => role === inheritedRole || role === groupRole) ?? null;
const above = (role: GrantedRole, right: Change['right']) => right === 'remove' || (right !== 'facilitator' && grantedRoles.indexOf(role) < grantedRoles.indexOf(right));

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
  const headers = useMemo(() => ({ 'X-Canevif-Account': accountId }), [accountId]);

  /** `keep` : après un changement, une relecture manquée laisse la liste et ce qui a été refusé à l’écran. */
  const load = useCallback(async (keep = false) => {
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
      return people;
    } catch (reason) {
      if (controller.signal.aborted) return;
      const lost = typeof reason === 'object' && reason !== null && 'status' in reason && [401, 403, 404].includes(reason.status as number);
      if (keep && !lost) return void setNotice(t('La liste n’a pas pu être relue : rechargez la page pour voir les droits actuels.'));
      setData(null);
      setFailure(errorText(reason));
    }
  }, [headers, path, request]);
  useEffect(() => { void load(); return () => reading.current?.abort(); }, [load]);

  const back = <button type="button" className="button button-secondary people-back" onClick={openBoard}><ArrowLeft size={16} aria-hidden="true"/>{' '}{t('Ouvrir le tableau')}</button>;
  if (!data) return <>{back}{failure ? <div className="error-banner" role="alert">{failure} <button type="button" className="text-button" onClick={() => void load()}>{t('Réessayer')}</button></div>
    : <p className="muted" role="status">{t('Chargement des personnes…')}</p>}</>;

  const { board, people } = data;
  const text = foldText(query.trim());
  const found = people.filter(person => !text || foldText(`${person.name} ${person.email}`).includes(text));
  const shown = found.filter(person => kind === 'all' || person.type === kind);
  // Seules les lignes visibles comptent : un filtre ne cache jamais une personne sur le point de perdre son accès.
  const chosen = shown.filter(person => ticked.has(person.userId) && changeable(person));
  const mayTick = shown.filter(changeable);

  const rights: [AccessRight, string][] = [...(data.facilitation ? [['facilitator', t('Peut animer')] as [AccessRight, string]] : []), ...grantedRoles.map(role => [role, roleRights[role]] as [AccessRight, string])];

  async function apply(person: BoardPerson, right: Change['right'], close: boolean) {
    const send = (address: string, method: string, body?: unknown) => request(address, method, body, AbortSignal.timeout(8000), headers);
    if (right === 'remove') return void await send(`${path}/share?member=${encodeURIComponent(person.userId)}${close ? '&restrict=1' : ''}`, 'DELETE');
    const facilitators = `${path}/facilitators/${encodeURIComponent(person.userId)}`;
    const granted = directRole(person as Member) as GrantedRole;
    const setRole = (role: GrantedRole) => send(`${path}/share`, 'PATCH', { userId: person.userId, role, expectedRole: granted, ...(close && { restrict: true }) });
    // Le droit de modifier vient avant l’animation ; un moindre droit la retire du même coup.
    if (right === 'facilitator') {
      if (person.role !== 'editor') await setRole('editor');
      if (!person.facilitator) await send(facilitators, 'PUT', { facilitator: true });
    } else {
      if (right === 'editor' && person.facilitator) await send(facilitators, 'PUT', { facilitator: false });
      // Fermer l’accès général passe par ce même appel, même si le droit est déjà celui voulu.
      if (right !== granted || close) await setRole(right);
    }
  }
  /** Une personne à la fois : ce qui a réussi reste fait, et la page dit qui a été refusé. */
  async function run({ people: targets, right }: Pick<Change, 'people' | 'right'>, close = false) {
    if (busy) return;
    setBusy(true); setError(''); setNotice('');
    const refused: string[] = [];
    for (const person of targets) {
      try { await apply(person, right, close); } catch (reason) { refused.push(t('{name} : {value}', { name: person.name, value: errorText(reason) })); }
    }
    setChange(null); setRestrict(false); setTicked(new Set());
    // Le compte rendu vient de la liste relue, jamais de ce qui a été demandé.
    const [now, access] = await Promise.all([load(true), close ? general.refresh() : undefined]);
    if (now) {
      const after = new Map(now.map(person => [person.userId, person]));
      const changed = targets.filter(person => {
        const next = after.get(person.userId);
        return !next || (right === 'remove' ? directRole(next as Member) === null
          : directRole(next as Member) !== directRole(person as Member) || Boolean(next.facilitator) !== Boolean(person.facilitator));
      });
      const kept = changed.flatMap(person => {
        const next = after.get(person.userId);
        const role = next && keptRole(next);
        return role && above(role, right) ? [t('{name} garde « {right} » par un salon ou un groupe.', { name: person.name, right: roleRights[role] })] : [];
      });
      const gone = right === 'remove' ? changed.filter(({ userId }) => !after.has(userId)).length : changed.length;
      setNotice([gone > 0 && (right === 'remove' ? plural(gone, '{count} accès retiré.', '{count} accès retirés.', { count: gone }) : plural(gone, '{count} droit modifié.', '{count} droits modifiés.', { count: gone })), ...kept,
        close && access?.general === null && t('L’accès général est repassé à « Restreint ».'),
        !changed.length && !refused.length && t('Aucun droit n’a changé.')].filter(Boolean).join(' '));
    }
    if (refused.length) setError(refused.join(' '));
    setBusy(false);
  }
  /** Retirer se confirme ; donner un droit que l’accès général rendrait aussitôt aussi. */
  async function ask(next: Pick<Change, 'people' | 'right'>) {
    if (busy) return;
    setNotice(''); setError('');
    if (next.right === 'facilitator' || next.right === 'editor') return void run(next);
    setBusy(true);
    const read = await general.refresh();
    setBusy(false);
    const role = !read ? 'unknown' : read.general?.active ? read.general.role : null;
    const entry = role === null || role === 'unknown' || above(role, next.right) ? role : null;
    if (next.right === 'remove' || entry) setChange({ ...next, entry });
    else void run(next);
  }
  function download() {
    const address = URL.createObjectURL(new Blob([peopleCsv(shown)], { type: 'text/csv;charset=utf-8' }));
    Object.assign(document.createElement('a'), { href: address, download: t('Personnes - {name}.csv', { name: board.name.replace(/[\\/:*?"<>|]/gu, ' ') }) }).click();
    setTimeout(() => URL.revokeObjectURL(address), 1000);
  }
  const tick = (userId: string) => setTicked(current => { const next = new Set(current); if (!next.delete(userId)) next.add(userId); return next; });
  const filters: [Kind, string][] = [['all', t('Tous')], ['member', t('Membres')], ['guest', t('Invités')]];

  return <div className="people-page">
    {back}
    <div className="admin-tabs" role="group" aria-label={t('Personnes et invitations')}>
      <button type="button" aria-pressed={tab === 'people'} aria-selected={tab === 'people'} onClick={() => setTab('people')}>{t('Personnes ({count})', { count: people.length })}</button>
      <button type="button" aria-pressed={tab === 'invitations'} aria-selected={tab === 'invitations'} onClick={() => setTab('invitations')}>{t('Invitations en attente ({count})', { count: invitations.invitations.length })}</button>
    </div>
    <div className="admin-toolbar">
      {tab === 'people' && <label className="admin-search"><Search size={17} aria-hidden="true"/><input type="search" value={query} aria-label={t('Rechercher une personne')} placeholder={t('Nom ou adresse')} autoComplete="off" onChange={event => setQuery(event.currentTarget.value)}/></label>}
      {tab === 'people' && <button type="button" className="button button-secondary" onClick={download}><Download size={16} aria-hidden="true"/>{' '}{t('Exporter en CSV')}</button>}
      <button type="button" className="button button-primary" onClick={event => { setNotice(''); setInviting(event.currentTarget); }}><UserPlus size={16} aria-hidden="true"/>{' '}{t('Inviter')}</button>
    </div>
    {notice && <p className="field-hint" role="status">{notice}</p>}
    {error && <p className="form-error" role="alert">{error}</p>}
    {tab === 'invitations' ? invitations.invitations.length || invitations.failed ? <PendingInvitations state={invitations} boardName={board.name} notify={setNotice}/> : <p className="admin-empty">{t('Aucune invitation en attente.')}</p> : <>
      <div className="home-chips" role="group" aria-label={t('Filtrer les personnes')}>{filters.map(([value, label]) => <button key={value} type="button" aria-pressed={kind === value} onClick={() => setKind(value)}>
        {label} ({value === 'all' ? found.length : found.filter(person => person.type === value).length})</button>)}</div>
      {chosen.length > 0 && <div className="admin-selection" role="group" aria-label={t('Personnes choisies')}><span aria-live="polite">{plural(chosen.length, '{count} personne choisie', '{count} personnes choisies', { count: chosen.length })}</span>
        <label className="library-select"><span className="sr-only">{t('Droit des personnes choisies')}</span><select value="" disabled={busy} onChange={event => void ask({ people: chosen, right: event.currentTarget.value as AccessRight })}>
          <option value="" disabled>{t('Changer le droit…')}</option>{rights.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        <button type="button" className="button button-danger" disabled={busy} onClick={() => void ask({ people: chosen, right: 'remove' })}>{t('Retirer l’accès')}</button></div>}
      {!shown.length ? <p className="admin-empty">{t('Personne ne correspond.')}</p> : <div className="people-scroll"><table className="admin-table people-table" aria-label={t('Personnes ayant accès')}>
        <thead><tr>
          <th scope="col"><input type="checkbox" aria-label={t('Choisir toutes les personnes affichées')} disabled={!mayTick.length} checked={mayTick.length > 0 && chosen.length === mayTick.length}
            onChange={event => setTicked(new Set(event.currentTarget.checked ? mayTick.map(({ userId }) => userId) : []))}/></th>
          {[t('Nom'), t('Type'), t('État'), tc('personne', 'Dernière modification'), t('Droit'), t('Télécharger'), t('Dupliquer'), t('Inviter')].map(label => <th key={label} scope="col">{label}</th>)}</tr></thead>
        <tbody>{shown.map(person => <tr key={person.userId}>
          <td>{changeable(person) && <input type="checkbox" aria-label={t('Choisir {name}', { name: person.name })} checked={ticked.has(person.userId)} onChange={() => tick(person.userId)}/>}</td>
          <th scope="row"><span className="people-name"><Avatar name={person.name} small decorative/><span><strong><a href={personHref(person.userId)}>{person.name}</a>{person.userId === accountId && ` ${t('(vous)')}`}</strong><small>{person.email}</small></span></span></th>
          <td data-label={t('Type')}>{typeLabel(person)}</td><td data-label={t('État')}>{stateLabel(person)}</td><td data-label={tc('personne', 'Dernière modification')}>{day(person.lastEdit)}</td>
          <td data-label={t('Droit')}>{changeable(person) ? <select aria-label={t('Droit de {name}', { name: person.name })} disabled={busy} value={person.facilitator ? 'facilitator' : directRole(person as Member) ?? person.role}
            onChange={event => void ask({ people: [person], right: event.currentTarget.value as AccessRight | 'remove' })}>
            {rights.map(([value, label]) => <option key={value} value={value}>{label}</option>)}<option value="remove">{t('Retirer l’accès')}</option></select>
            : <>{rightLabel(person)}{person.role !== 'owner' && <small>{t('Par un salon ou un groupe')}</small>}</>}</td>
          <td data-label={t('Télécharger')}>{mayDownload(person)}</td><td data-label={t('Dupliquer')}>{ownerOnly(person)}</td><td data-label={t('Inviter')}>{ownerOnly(person)}</td>
        </tr>)}</tbody></table></div>}
    </>}
    {change && <Dialog title={change.right === 'remove' ? t('Retirer l’accès') : t('Changer le droit')} dismissible={!busy} onClose={() => { setChange(null); setRestrict(false); }}>
      <p>{change.right === 'remove' ? t('Retirer l’accès donné à :') : t('« {right} » pour :', { right: roleRights[change.right as GrantedRole] })}</p>
      <ul className="admin-chosen">{change.people.map(person => { const kept = keptRole(person); return <li key={person.userId}>{person.name} <small>{person.email}</small>
        {kept && above(kept, change.right) && <small>{' · '}{t('garde « {right} » par un salon ou un groupe', { right: roleRights[kept] })}</small>}</li>; })}</ul>
      {change.entry && <label className="checkbox-field"><input type="checkbox" checked={restrict} onChange={event => setRestrict(event.currentTarget.checked)}/>
        {change.entry === 'unknown' ? t('Repasser aussi l’accès général à « Restreint » : il n’a pas pu être vérifié, et ces personnes pourraient retrouver un accès en rouvrant le lien.')
          : t('Repasser aussi l’accès général à « Restreint » : sinon, ces personnes retrouveront « {right} » en rouvrant le lien.', { right: roleRights[change.entry] })}</label>}
      <div className="dialog-actions"><button type="button" className="button button-secondary" disabled={busy} onClick={() => { setChange(null); setRestrict(false); }}>{t('Annuler')}</button>
        <button type="button" className="button button-danger" disabled={busy} onClick={() => void run(change, restrict)}>{busy ? t('Enregistrement…') : change.right === 'remove' ? t('Retirer l’accès') : t('Changer le droit')}</button></div>
    </Dialog>}
    {inviting && <Dialog title={t('Inviter dans « {name} »', { name: board.name })} restoreFocus={inviting} onClose={() => setInviting(null)}><div className="share-dialog">
      <InviteForm boardId={boardId} accountId={accountId} request={request} directGrants={data.directGrants} workspace={Boolean(board.organizationId)} members={people as unknown as Member[]} invitations={invitations}
        onMembers={() => void load()} onPrepared={() => {}} notify={setNotice}/>
      {notice && <p className="field-hint" role="status">{notice}</p>}
      <PendingInvitations state={invitations} boardName={board.name} notify={setNotice}/>
    </div></Dialog>}
  </div>;
}
