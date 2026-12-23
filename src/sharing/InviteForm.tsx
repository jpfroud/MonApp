import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { errorText } from '../error-text';
import type { ApiRequest, Member } from '../model';
import { grantedRoles, isAddress, roleRights, typedAddresses, type GrantedRole } from './access';
import type { InvitationHours, InvitationsState } from './invitations';

const mostAddresses = 20;
export const roleOptions = grantedRoles.map(role => <option key={role} value={role}>{roleRights[role]}</option>);
interface Person { userId: string; name: string; email: string }

export function RoleSelect({ value, disabled, onChange, ...naming }: {
  value: GrantedRole; disabled?: boolean; onChange: (role: GrantedRole) => void; name?: string; 'aria-label': string;
}) {
  return <select {...naming} value={value} disabled={disabled} onChange={event => onChange(event.currentTarget.value as GrantedRole)}>
    {roleOptions}
  </select>;
}

export function DurationSelect({ value, disabled, onChange }: { value: InvitationHours; disabled?: boolean; onChange: (hours: InvitationHours) => void }) {
  return <select value={value} disabled={disabled} onChange={event => onChange(event.currentTarget.value === '168' ? 168 : 24)}>
    <option value="24">24 heures</option><option value="168">7 jours</option>
  </select>;
}

/**
 * Un membre de l’espace entre aussitôt. Pour toute autre adresse, une invitation à usage unique, à transmettre soi-même :
 * une adresse n’est jamais vérifiée à l’inscription, elle ne donne donc pas d’accès. En HTTP, l’ajout direct par adresse reste possible.
 */
export function InviteForm({ boardId, accountId, request, directGrants, workspace, members, invitations: state, onMembers, onPrepared, notify }: {
  boardId: string; accountId: string; request: ApiRequest; directGrants: boolean;
  /** Le tableau est dans un espace de travail : ses membres sont proposés. */
  workspace: boolean; members?: Member[]; invitations: InvitationsState;
  onMembers: (members: Member[]) => void; onPrepared: (invitationId: string) => void; notify: (message: string) => void;
}) {
  const hint = useId();
  const list = useId();
  const field = useRef<HTMLInputElement>(null);
  const [addresses, setAddresses] = useState('');
  const [role, setRole] = useState<GrantedRole>('editor');
  const [hours, setHours] = useState<InvitationHours>(24);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [joined, setJoined] = useState<string[]>([]);
  const [people, setPeople] = useState<{ query: string; found: Person[] }>({ query: '', found: [] });
  const [active, setActive] = useState(0);
  const path = `/boards/${encodeURIComponent(boardId)}`;
  const headers = { 'X-MonApp-Account': accountId };
  const query = workspace ? addresses.slice(addresses.lastIndexOf(',') + 1).trim() : '';
  const shown = query && people.query === query ? people.found : [];
  const current = Math.min(active, shown.length - 1);
  /** Les options n’apparaissent qu’avec une adresse : la fenêtre s’ouvre sur un seul champ. */
  const composing = addresses.trim() !== '' || busy;

  // Au doigt, le clavier de l’écran couvrirait la fenêtre avant qu’on l’ait lue.
  useEffect(() => { if (!window.matchMedia('(pointer: coarse)').matches) field.current?.focus({ preventScroll: true }); }, []);

  useEffect(() => {
    if (query.length < 2) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void request<{ people: Person[] }>(`${path}/share/candidates`, 'POST', { query }, AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]), { 'X-MonApp-Account': accountId })
        .then(result => { if (!controller.signal.aborted) { setPeople({ query, found: result.people }); setActive(0); } }, () => {});
    }, 200);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [accountId, path, query, request]);

  async function join(person: Person) {
    const result = await request<{ members: Member[]; already: boolean }>(`${path}/share/members`, 'POST', { userId: person.userId, role }, AbortSignal.timeout(8000), headers);
    onMembers(result.members);
    return result.already;
  }

  async function choose(person: Person) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const already = await join(person);
      setAddresses(value => value.slice(0, value.lastIndexOf(',') + 1));
      setPeople({ query: '', found: [] });
      notify(already ? `${person.name} avait déjà accès.` : `${person.name} a maintenant accès au tableau.`);
    } catch (failure) { setError(errorText(failure)); }
    finally { setBusy(false); field.current?.focus(); }
  }

  function move(event: KeyboardEvent<HTMLInputElement>) {
    if (!shown.length || event.nativeEvent.isComposing) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') setActive((current + (event.key === 'ArrowDown' ? 1 : shown.length - 1)) % shown.length);
    else if (event.key === 'Enter') void choose(shown[current]);
    // Échap ferme la liste, pas la fenêtre.
    else if (event.key === 'Escape') { event.stopPropagation(); setPeople({ query: '', found: [] }); }
    else return;
    event.preventDefault();
  }

  /** L’adresse exacte d’un membre de l’espace vaut le choix de son nom ; le serveur ne rapproche rien d’autre. */
  async function workspaceMember(email: string) {
    if (!workspace) return undefined;
    const { people: found } = await request<{ people: Person[] }>(`${path}/share/candidates`, 'POST', { query: email }, AbortSignal.timeout(8000), headers);
    return found.find(person => person.email.toLowerCase() === email.toLowerCase());
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const emails = typedAddresses(addresses);
    if (!emails.length) return;
    if (emails.length > mostAddresses) { setError(`${mostAddresses} adresses au plus à la fois.`); return; }
    const wrong = emails.find(email => !isAddress(email));
    if (wrong) { setError(`« ${wrong} » n’est ni une personne proposée, ni une adresse e-mail complète.`); return; }
    const present = members?.find(member => member.email && emails.some(email => email.toLowerCase() === member.email.toLowerCase()));
    if (present && (!directGrants || present.userId === accountId)) {
      setError(present.userId === accountId ? 'Cette adresse est la vôtre.' : `${present.name} a déjà accès. Changez son droit dans la liste.`);
      return;
    }
    setBusy(true);
    setError('');
    const left = [...emails];
    const refused: string[] = [];
    const used: string[] = [];
    let reason = '';
    let links = 0;
    let entered = '';
    for (const email of emails) {
      try {
        const person = directGrants ? undefined : await workspaceMember(email);
        if (directGrants) {
          const { members: present } = await request<{ members: Member[] }>(`${path}/share`, 'POST', { email, role }, undefined, headers);
          onMembers(present);
          entered = present.find(member => member.email.toLowerCase() === email.toLowerCase())?.name ?? email;
        } else if (person) { await join(person); entered = person.name; }
        else {
          // Inviter de nouveau remplace : l’ancien lien, peut-être plus permissif, ne reste pas valable à côté du nouveau.
          const former = state.invitations.find(item => item.email?.toLowerCase() === email.toLowerCase());
          if (former && !await state.cancel(former)) used.push(email);
          onPrepared((await state.create({ role, hours, email, message: message ?? '' })).id);
          links++;
        }
        left.splice(left.indexOf(email), 1);
      } catch (failure) {
        refused.push(email);
        reason = errorText(failure);
        // Seule une adresse inconnue laisse une chance aux suivantes.
        if (!(typeof failure === 'object' && failure !== null && 'status' in failure && failure.status === 404)) break;
      }
    }
    setAddresses(left.join(', '));
    setError(refused.length ? emails.length > 1 ? `Non ajoutée : ${refused.join(', ')}. ${reason}` : reason : '');
    setJoined(used);
    if (!left.length) setMessage(null);
    if (left.length < emails.length) notify(links ? 'Invitation prête : envoyez-la vous-même.' : emails.length === 1 ? `${entered} a maintenant accès au tableau.` : 'Accès mis à jour.');
    setBusy(false);
  }

  return <section className="share-invite" aria-label="Inviter des personnes">
    <form onSubmit={submit}>
      <span className="share-invite-field">
        <input ref={field} name="email" type={workspace ? 'text' : 'email'} multiple={!workspace || undefined} required autoComplete="off" autoCapitalize="none" spellCheck={false}
          aria-label={workspace ? 'Nom ou adresse e-mail' : 'Adresse e-mail'} aria-describedby={hint} readOnly={busy}
          {...(workspace && { role: 'combobox', 'aria-expanded': shown.length > 0, 'aria-controls': list, 'aria-autocomplete': 'list' as const,
            'aria-activedescendant': shown.length ? `${list}-${current}` : undefined })}
          enterKeyHint="send" placeholder={workspace ? 'Nom ou e-mail à inviter' : 'Adresse e-mail à inviter'} value={addresses} onKeyDown={move}
          onChange={event => setAddresses(event.currentTarget.value)}/>
        {workspace && <ul id={list} role="listbox" aria-label="Membres de l’espace" hidden={!shown.length}>{shown.map((person, index) =>
          <li key={person.userId} id={`${list}-${index}`} role="option" aria-selected={index === current}
            onPointerDown={event => event.preventDefault()} onClick={() => void choose(person)}><strong>{person.name}</strong><small>{person.email}</small></li>)}</ul>}
        {workspace && <span className="sr-only" role="status">{shown.length ? `${shown.length} ${shown.length === 1 ? 'personne proposée' : 'personnes proposées'}. Entrée donne accès.` : ''}</span>}
      </span>
      <RoleSelect name="role" aria-label="Rôle" value={role} onChange={setRole} disabled={busy}/>
      {composing && <div className="share-invite-options">
        {!directGrants && <label>Durée du lien <DurationSelect value={hours} onChange={setHours} disabled={busy}/></label>}
        {!directGrants && message === null && <button type="button" className="text-button" onClick={() => setMessage('')}>Ajouter un message</button>}
        <button className="button button-secondary" aria-disabled={busy || undefined}>Inviter</button>
      </div>}
    </form>
    {composing && !directGrants && message !== null && <textarea aria-label="Message de l’invitation" rows={2} maxLength={500} placeholder="Message de l’invitation (facultatif)" value={message} autoFocus onChange={event => setMessage(event.currentTarget.value)}/>}
    <p id={hint} className={composing ? 'field-hint' : 'sr-only'}>{directGrants ? 'Chaque personne doit avoir un compte Canevif.'
      : `${workspace ? 'Un membre de l’espace entre aussitôt. Pour toute autre adresse, Canevif' : 'Canevif'} prépare un lien à envoyer vous-même : aucun courriel ne part d’ici.`}<span className="sr-only"> Séparez plusieurs adresses par des virgules.</span></p>
    {error && <p className="form-error" role="alert">{error}</p>}
    {joined.length > 0 && <p className="field-hint" role="status">L’invitation précédente de {joined.join(', ')} avait déjà servi ou expiré.
      Si cette personne a déjà accès, changez son droit dans la liste.</p>}
  </section>;
}
