import { FileUp } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import { errorText } from '../error-text';
import type { ApiRequest, Member } from '../model';
import { Icon } from '../ui';
import { roleRights, type GrantedRole } from './access';
import { largestAddressList, readAddressList, refusalLabel, type AddressLine } from './address-list';
import { addressInviter, onlyThisAddress } from './invite-address';
import { DurationSelect, RoleSelect } from './InviteForm';
import { invitationUrl, type InvitationHours, type InvitationsState } from './invitations';

type Outcome = { state: 'entered' | 'already' | 'link' | 'failed'; detail?: string; url?: string };
const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;
const outcomes = { entered: 'A maintenant accès', already: 'Avait déjà accès', link: 'Lien prêt', failed: 'Refusée' };

/** Un fichier d’une colonne d’adresses, un droit pour toutes. Rien ne part avant l’aperçu ; chaque adresse a sa réponse. */
export function InviteList({ boardId, accountId, request, directGrants, workspace, members, invitations, onMembers, onPrepared }: {
  boardId: string; accountId: string; request: ApiRequest; directGrants: boolean; workspace: boolean; members?: Member[]; invitations: InvitationsState;
  onMembers: (members: Member[]) => void; onPrepared: (invitationId: string) => void;
}) {
  const hint = useId();
  const input = useRef<HTMLInputElement>(null);
  const chooser = useRef<HTMLButtonElement>(null);
  const [name, setName] = useState('');
  const [lines, setLines] = useState<AddressLine[]>([]);
  const [answers, setAnswers] = useState<ReadonlyMap<number, Outcome>>(() => new Map());
  const [role, setRole] = useState<GrantedRole>('editor');
  const [hours, setHours] = useState<InvitationHours>(168);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [copied, setCopied] = useState(false);
  const inviter = addressInviter({ boardId, accountId, request, directGrants, workspace, invitations, onMembers });
  const accepted = lines.filter(({ refusal }) => !refusal);
  const waiting = accepted.filter(({ line }) => !answers.has(line) || answers.get(line)?.state === 'failed');
  const links = accepted.flatMap(({ line, address }) => { const url = answers.get(line)?.url; return url ? [`${address}\t${url}`] : []; });

  async function read(file: File | undefined) {
    if (input.current) input.current.value = '';
    if (!file || busy) return;
    setAnswers(new Map());
    setLines([]);
    setStatus('');
    setCopied(false);
    setName(file.name);
    if (file.size > largestAddressList) { setError('Ce fichier est trop lourd pour une liste d’adresses : 64 Ko au plus.'); return; }
    try {
      const found = readAddressList(await file.text(), { own: members?.find(({ userId }) => userId === accountId)?.email, present: members?.map(({ email }) => email).filter(Boolean) ?? [] });
      setLines(found);
      setError(found.length ? '' : 'Ce fichier ne contient aucune adresse.');
    } catch { setError('Ce fichier n’a pas pu être lu.'); }
  }

  async function send() {
    if (busy || !waiting.length) return;
    setBusy(true);
    setError('');
    setStatus('');
    setCopied(false);
    const next = new Map(answers);
    for (const { line, address } of waiting) {
      try {
        const answer = await inviter.invite(address, { role, hours });
        if ('entered' in answer) next.set(line, { state: answer.already ? 'already' : 'entered' });
        else {
          onPrepared(answer.invitation);
          next.set(line, { state: 'link', url: answer.token && invitationUrl(answer.token) });
        }
      } catch (failure) {
        next.set(line, { state: 'failed', detail: errorText(failure) });
        if (!onlyThisAddress(failure)) { setError(`L’envoi s’est arrêté à ${address} : ${errorText(failure)} Les adresses qui restent peuvent repartir.`); break; }
      } finally { setAnswers(new Map(next)); }
    }
    const count = (state: Outcome['state']) => accepted.filter(({ line }) => next.get(line)?.state === state).length;
    const failed = count('failed');
    setStatus([count('entered') && plural(count('entered'), 'personne a maintenant accès', 'personnes ont maintenant accès'),
      count('already') && plural(count('already'), 'avait déjà accès', 'avaient déjà accès'),
      count('link') && `${plural(count('link'), 'lien prêt', 'liens prêts')}, à envoyer vous-même`,
      failed && plural(failed, 'adresse refusée', 'adresses refusées')].filter(Boolean).join(' · ') || 'Aucune adresse envoyée.');
    setBusy(false);
  }

  async function copy() {
    try { await navigator.clipboard.writeText(links.join('\n')); setCopied(true); setError(''); }
    catch { setError('La copie a été refusée par le navigateur. Chaque lien se copie aussi depuis « Invitations en attente ».'); }
  }

  const refused = lines.length - accepted.length;
  return <section className="share-list" aria-label="Inviter une liste">
    <h3>Inviter une liste</h3>
    <p id={hint} className="field-hint">Un fichier CSV d’une seule colonne, une adresse par ligne, 50 au plus. {directGrants ? 'Chaque personne doit avoir un compte Canevif.'
      : `${workspace ? 'Un membre de l’espace entre aussitôt ; pour toute autre adresse' : 'Pour chaque adresse'}, Canevif prépare un lien à envoyer vous-même.`}</p>
    <input ref={input} type="file" accept=".csv,.txt,text/csv,text/plain" hidden aria-label="Fichier d’adresses" onChange={event => void read(event.currentTarget.files?.[0])}/>
    <button ref={chooser} type="button" className="button button-secondary" aria-describedby={hint} aria-disabled={busy || undefined} onClick={() => { if (!busy) input.current?.click(); }}><FileUp size={15} aria-hidden="true"/> {lines.length ? 'Choisir un autre fichier' : 'Choisir un fichier CSV'}</button>
    {lines.length > 0 && <>
      <p className="share-list-count"><strong>{name}</strong> · {plural(accepted.length, 'adresse à inviter', 'adresses à inviter')}{refused > 0 && ` · ${plural(refused, 'ligne écartée', 'lignes écartées')}`}</p>
      <div className="share-list-lines" role="group" aria-label="Adresses du fichier" tabIndex={0}><ul>{lines.map(({ line, address, refusal }) => {
        const answer = answers.get(line);
        return <li key={line} className={refusal || answer?.state === 'failed' ? 'share-list-refused' : undefined}><span>{address}</span>
          <small>{refusal ? `Ligne ${line} écartée : ${refusalLabel(refusal)}` : answer ? answer.detail ? `${outcomes[answer.state]} : ${answer.detail}` : outcomes[answer.state] : roleRights[role]}</small></li>;
      })}</ul></div>
      {waiting.length > 0 && <div className="share-link-options">
        <label>Droit de la liste<RoleSelect aria-label="Droit de la liste" value={role} onChange={setRole} disabled={busy}/></label>
        {!directGrants && <label>Durée des liens<DurationSelect value={hours} onChange={setHours} disabled={busy}/></label>}
        <button type="button" className="button button-primary" aria-disabled={busy || undefined} onClick={() => void send()}>{busy ? 'Envoi en cours…' : `Inviter ${plural(waiting.length, 'personne', 'personnes')}`}</button>
      </div>}
      {links.length > 0 && !busy && <button type="button" className="button button-secondary" onClick={() => void copy()}><Icon name={copied ? 'check' : 'copy'} size={15}/>{copied ? 'Adresses et liens copiés' : 'Copier les adresses et leurs liens'}</button>}
    </>}
    <p className="field-hint" role="status">{status}</p>
    {error && <p className="form-error" role="alert">{error}</p>}
  </section>;
}
