import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { errorText } from '../error-text';
import type { ApiRequest, Member } from '../model';
import { grantedRoles, isAddress, roleRights, typedAddresses, type GrantedRole } from './access';
import { addressInviter, onlyThisAddress, type InvitedPerson as Person } from './invite-address';
import type { InvitationHours, InvitationsState } from './invitations';
import { plural, t } from '../i18n/text.ts';
import { useUnsavedWriting } from '../unsaved-writing';

const mostAddresses = 20;
export const roleOptions = grantedRoles.map(role => <option key={role} value={role}>{roleRights[role]}</option>);

export function RoleSelect({ value, disabled, onChange, ...naming }: {
  value: GrantedRole; disabled?: boolean; onChange: (role: GrantedRole) => void; name?: string; 'aria-label': string;
}) {
  return <select {...naming} value={value} disabled={disabled} onChange={event => onChange(event.currentTarget.value as GrantedRole)}>
    {roleOptions}
  </select>;
}

export function DurationSelect({ value, disabled, onChange }: { value: InvitationHours; disabled?: boolean; onChange: (hours: InvitationHours) => void }) {
  return <select value={value} disabled={disabled} onChange={event => onChange(event.currentTarget.value === '168' ? 168 : 24)}>
    <option value="24">{t('24 heures')}</option><option value="168">{t('7 jours')}</option>
  </select>;
}

/** Le premier champ de la fenêtre : un nom de l’espace, ou des adresses. */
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
  const inviter = addressInviter({ boardId, accountId, request, directGrants, workspace, invitations: state, onMembers });
  const query = workspace ? addresses.slice(addresses.lastIndexOf(',') + 1).trim() : '';
  const shown = query && people.query === query ? people.found : [];
  const current = Math.min(active, shown.length - 1);
  // Une recherche de quelques lettres ne vaut pas une question ; des adresses ou un message, si.
  useUnsavedWriting([addresses.includes('@') ? addresses : '', message ?? ''].filter(text => text.trim()).join('\n\n'));
  /** Les options n’apparaissent qu’avec une adresse : la fenêtre s’ouvre sur un seul champ. */
  const composing = addresses.trim() !== '' || busy;

  // Au doigt, le clavier de l’écran couvrirait la fenêtre avant qu’on l’ait lue.
  useEffect(() => { if (!window.matchMedia('(pointer: coarse)').matches) field.current?.focus({ preventScroll: true }); }, []);

  useEffect(() => {
    if (query.length < 2) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void request<{ people: Person[] }>(`${path}/share/candidates`, 'POST', { query }, AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]), { 'X-Canevif-Account': accountId })
        .then(result => { if (!controller.signal.aborted) { setPeople({ query, found: result.people }); setActive(0); } }, () => {});
    }, 200);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [accountId, path, query, request]);

  async function choose(person: Person) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const already = await inviter.join(person, role);
      setAddresses(value => value.slice(0, value.lastIndexOf(',') + 1));
      setPeople({ query: '', found: [] });
      notify(already ? t('{name} avait déjà accès.', { name: person.name }) : t('{name} a maintenant accès au tableau.', { name: person.name }));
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

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const emails = typedAddresses(addresses);
    if (!emails.length) return;
    if (emails.length > mostAddresses) { setError(t('{mostAddresses} adresses au plus à la fois.', { mostAddresses })); return; }
    const wrong = emails.find(email => !isAddress(email));
    if (wrong) { setError(t('« {wrong} » n’est ni une personne proposée, ni une adresse e-mail complète.', { wrong })); return; }
    const present = members?.find(member => member.email && emails.some(email => email.toLowerCase() === member.email.toLowerCase()));
    if (present && (!directGrants || present.userId === accountId)) {
      setError(present.userId === accountId ? t('Cette adresse est la vôtre.') : t('{name} a déjà accès. Changez son droit dans la liste.', { name: present.name }));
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
        const answer = await inviter.invite(email, { role, hours, message: message ?? '' });
        if ('entered' in answer && answer.already) {
          refused.push(email);
          reason = t('{entered} a déjà accès. Changez son droit dans la liste.', { entered: answer.entered });
          continue;
        }
        if ('entered' in answer) entered = answer.entered;
        else {
          if (answer.replaced) used.push(email);
          onPrepared(answer.invitation);
          links++;
        }
        left.splice(left.indexOf(email), 1);
      } catch (failure) {
        refused.push(email);
        reason = errorText(failure);
        if (!onlyThisAddress(failure)) break;
      }
    }
    setAddresses(left.join(', '));
    setError(refused.length ? emails.length > 1 ? t('Non ajoutée : {addresses}. {reason}', { addresses: refused.join(', '), reason }) : reason : '');
    setJoined(used);
    if (!left.length) setMessage(null);
    if (left.length < emails.length) notify(links ? t('Invitation prête : envoyez-la vous-même.') : plural(emails.length, '{entered} a maintenant accès au tableau.', 'Accès mis à jour.', { entered }));
    setBusy(false);
  }

  return <section className="share-invite" aria-label={t('Inviter des personnes')}>
    <form onSubmit={submit}>
      <span className="share-invite-field">
        <input ref={field} name="email" type={workspace ? 'text' : 'email'} multiple={!workspace || undefined} required autoComplete="off" autoCapitalize="none" spellCheck={false}
          aria-label={workspace ? t('Nom ou adresse e-mail') : t('Adresse e-mail')} aria-describedby={hint} readOnly={busy}
          {...(workspace && { role: 'combobox', 'aria-expanded': shown.length > 0, 'aria-controls': list, 'aria-autocomplete': 'list' as const,
            'aria-activedescendant': shown.length ? `${list}-${current}` : undefined })}
          enterKeyHint="send" placeholder={workspace ? t('Nom ou e-mail à inviter') : t('Adresse e-mail à inviter')} value={addresses} onKeyDown={move}
          onChange={event => setAddresses(event.currentTarget.value)}/>
        {workspace && <ul id={list} role="listbox" aria-label={t('Membres de l’espace')} hidden={!shown.length}>{shown.map((person, index) =>
          <li key={person.userId} id={`${list}-${index}`} role="option" aria-selected={index === current}
            onPointerDown={event => event.preventDefault()} onClick={() => void choose(person)}><strong>{person.name}</strong><small>{person.email}</small></li>)}</ul>}
        {workspace && <span className="sr-only" role="status">{shown.length ? plural(shown.length, '{count} personne proposée. Entrée donne accès.', '{count} personnes proposées. Entrée donne accès.', { count: shown.length }) : ''}</span>}
      </span>
      <RoleSelect name="role" aria-label={t('Rôle')} value={role} onChange={setRole} disabled={busy}/>
      {composing && <div className="share-invite-options">
        {!directGrants && <label>{t('Durée du lien')}{' '}<DurationSelect value={hours} onChange={setHours} disabled={busy}/></label>}
        {!directGrants && message === null && <button type="button" className="text-button" onClick={() => setMessage('')}>{t('Ajouter un message')}</button>}
        <button className="button button-secondary" aria-disabled={busy || undefined}>{t('Inviter')}</button>
      </div>}
    </form>
    {composing && !directGrants && message !== null && <textarea aria-label={t('Message de l’invitation')} rows={2} maxLength={500} placeholder={t('Message de l’invitation (facultatif)')} value={message} autoFocus onChange={event => setMessage(event.currentTarget.value)}/>}
    <p id={hint} className={composing ? 'field-hint' : 'sr-only'}>{directGrants ? t('Chaque personne doit avoir un compte Canevif.')
      : workspace ? t('Un membre de l’espace entre aussitôt. Pour toute autre adresse, Canevif prépare un lien à envoyer vous-même : aucun courriel ne part d’ici.')
        : t('Canevif prépare un lien à envoyer vous-même : aucun courriel ne part d’ici.')}<span className="sr-only">{' '}{t('Séparez plusieurs adresses par des virgules.')}</span></p>
    {error && <p className="form-error" role="alert">{error}</p>}
    {joined.length > 0 && <p className="field-hint" role="status">{t('L’invitation précédente de {addresses} n’était plus valable : utilisée, annulée ou expirée. Si cette personne a déjà accès, changez son droit dans la liste.', { addresses: joined.join(', ') })}</p>}
  </section>;
}
