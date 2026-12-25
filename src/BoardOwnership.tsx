import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { getApiError, type BoardSummary, type Member } from './model';
import './board-ownership.css';
import { t } from './i18n/text.ts';

type TransferResult = { board: BoardSummary; members: Member[] };
type Step = 'closed' | 'pick' | 'confirm';
interface Props {
  boardId: string;
  accountId: string;
  members: Member[];
  onTransferred: (result: TransferResult) => void;
}

function OwnershipPanel({ boardId, accountId, members, onTransferred }: Props) {
  const title = useId();
  const controls = useId();
  const confirmation = useId();
  const [step, setStep] = useState<Step>('closed');
  const [targetId, setTargetId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const trigger = useRef<HTMLButtonElement>(null);
  const picker = useRef<HTMLSelectElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const opened = useRef(false);
  const transfer = useRef<AbortController | null>(null);
  const candidates = members.filter(member => member.role !== 'owner');
  const target = candidates.find(member => member.userId === targetId);
  const eligible = Boolean(target);

  useEffect(() => () => transfer.current?.abort(), []);

  useLayoutEffect(() => {
    if (step === 'pick') picker.current?.focus();
    else if (step === 'confirm' && eligible) cancel.current?.focus();
    else if (step === 'closed' && opened.current) trigger.current?.focus();
  }, [step, eligible]);

  useEffect(() => {
    if (!targetId || eligible || busy) return;
    setTargetId('');
    if (step === 'confirm') setStep('pick');
    if (step !== 'closed') setError(t('Cette personne ne peut plus recevoir la propriété du tableau.'));
  }, [targetId, eligible, busy, step]);

  function toggle() {
    opened.current = true;
    setError('');
    setStep(step === 'closed' ? 'pick' : 'closed');
  }

  async function confirmTransfer() {
    if (step !== 'confirm' || transfer.current) return;
    const selected = members.find(member => member.userId === targetId && member.role !== 'owner');
    if (!selected) {
      setError(t('Cette personne ne peut plus recevoir la propriété du tableau.'));
      setTargetId('');
      setStep('pick');
      return;
    }
    const controller = new AbortController();
    transfer.current = controller;
    setBusy(true);
    setError('');
    try {
      const response = await fetch(`/api/boards/${encodeURIComponent(boardId)}/ownership`, {
        method: 'POST', credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', 'X-Canevif-Account': accountId },
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(8_000)]),
        body: JSON.stringify({ userId: selected.userId }),
      });
      const data: unknown = await response.json().catch(() => null);
      if (controller.signal.aborted) return;
      if (!response.ok) {
        setError(response.status >= 500 ? t('Réponse du serveur indisponible.') : getApiError(data, t('Le transfert est indisponible.')));
        setStep('pick');
        return;
      }
      const result = data as Partial<TransferResult> | null;
      if (result?.board?.id !== boardId || result.board.ownerId !== selected.userId || result.board.role !== 'editor' || !Array.isArray(result.members)) {
        throw new Error(t('Réponse de transfert invalide.'));
      }
      onTransferred({ board: result.board, members: result.members });
    } catch {
      if (!controller.signal.aborted) {
        setError(t('Réponse du serveur indisponible.'));
        setStep('pick');
      }
    } finally {
      if (transfer.current === controller) transfer.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  return <section className="board-ownership" aria-labelledby={title}>
    <h3 id={title}>{t('Propriété du tableau')}</h3>
    {candidates.length > 0 && <button ref={trigger} type="button" className="button button-secondary board-ownership-button"
      aria-expanded={step !== 'closed'} aria-controls={step === 'closed' ? undefined : controls} disabled={busy} onClick={toggle}>
      {t('Transférer la propriété')}
    </button>}
    {!candidates.length && !busy && <p className="board-ownership-detail">{t('Ajoutez un membre au tableau pour lui transférer la propriété.')}</p>}
    {step !== 'closed' && candidates.length > 0 && <div className="board-ownership-controls" id={controls}>
      <div className="board-ownership-fields">
        <label>{t('Nouvelle personne propriétaire')}<select ref={picker} value={eligible ? targetId : ''} disabled={busy || step === 'confirm'} onChange={event => {
          setTargetId(event.target.value);
          setError('');
        }}>
          <option value="" disabled>{t('Choisir un membre')}</option>
          {candidates.map(member => <option key={member.userId} value={member.userId}>{member.name}{member.email && ` · ${member.email}`}</option>)}
        </select></label>
        {step === 'pick' && <button className="button button-secondary board-ownership-button" type="button" disabled={!eligible || busy} onClick={() => {
          setError('');
          setStep('confirm');
        }}>{t('Préparer le transfert')}</button>}
      </div>
      {step === 'confirm' && target && <div className="board-ownership-confirm" role="group" aria-labelledby={confirmation}>
        <p id={confirmation}><strong>{target.email ? t('Transférer la propriété à {name} ({email}) ?', { name: target.name, email: target.email }) : t('Transférer la propriété à {name} ?', { name: target.name })}</strong></p>
        <p>{t('Cette personne gérera les accès, les invitations et l’archivage du tableau. Vous deviendrez éditeur. Les liens d’invitation existants seront invalidés et l’accès général repassera à « Restreint ».')}</p>
        <div className="board-ownership-actions">
          <button ref={cancel} type="button" className="button button-secondary board-ownership-button" disabled={busy} onClick={() => setStep('pick')}>{t('Annuler le transfert')}</button>
          <button type="button" className="button button-danger board-ownership-button" disabled={busy} onClick={() => void confirmTransfer()}>{busy ? t('Transfert en cours…') : t('Confirmer le transfert')}</button>
        </div>
      </div>}
    </div>}
    {error && <p className="board-ownership-error" role="alert">{error}</p>}
  </section>;
}

export function BoardOwnership(props: Props) {
  return <OwnershipPanel key={`${props.accountId}:${props.boardId}`} {...props}/>;
}

export default BoardOwnership;
