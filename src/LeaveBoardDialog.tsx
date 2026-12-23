import { useEffect, useState } from 'react';
import { forgetBoardDrafts } from './board-outbox';
import { forgetCommentDrafts } from './board-panels/comment-drafts';
import { getApiError } from './model';
import { forgetTableViews } from './table-saved-view-storage';
import { Dialog } from './ui';
import './leave-board.css';

type Membership = { canLeave: boolean; reason?: string };

const codeOf = (data: unknown) => data && typeof data === 'object' && 'code' in data ? data.code : undefined;

async function callMembership(boardId: string, accountId: string, method: 'GET' | 'DELETE', signal: AbortSignal): Promise<unknown> {
  const response = await fetch(`/api/boards/${encodeURIComponent(boardId)}/membership`, { method, signal, cache: 'no-store', credentials: 'same-origin',
    headers: { 'X-MonApp-Account': accountId } });
  const data: unknown = await response.json().catch(() => null);
  // La réponse d’un premier départ s’est perdue : la personne n’a déjà plus accès. Un serveur qui ne connaît pas le départ
  // répond aussi 404, avec un autre code : rien n’a alors été fait.
  if (method === 'DELETE' && response.status === 404 && codeOf(data) === 'board_not_found') return null;
  if (!response.ok) throw new Error(getApiError(data, 'Le service est indisponible. Réessayez.'));
  return data;
}

/** Le départ est acquis : un stockage bloqué laisse au pire des brouillons chiffrés, que plus rien ne peut envoyer. */
function forgetLocally(accountId: string, boardId: string) {
  forgetCommentDrafts(accountId, boardId);
  void forgetBoardDrafts(accountId, boardId).catch(() => {});
  void forgetTableViews(accountId, boardId).catch(() => {});
}

/** Départ volontaire. Le serveur dit d’abord si l’accès peut se retirer ainsi, puis la personne confirme. */
export default function LeaveBoardDialog({ board, accountId, restoreFocus, obstacle, close, onSent, onLeft }: {
  board: { id: string; name: string }; accountId: string; restoreFocus: HTMLElement | null;
  /** Travail pas encore enregistré, dit à la personne ; rien si elle peut partir. */
  obstacle?: () => string | undefined; close: () => void;
  /** Vrai dès que la demande part, faux si le serveur la refuse : l’accès peut disparaître avant la réponse. */
  onSent?: (sent: boolean) => void; onLeft: () => void;
}) {
  const [membership, setMembership] = useState<Membership | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    void callMembership(board.id, accountId, 'GET', AbortSignal.any([controller.signal, AbortSignal.timeout(8_000)]))
      .then(data => { if (!controller.signal.aborted) setMembership(data as Membership); })
      .catch(failure => { if (!controller.signal.aborted) setError(readable(failure)); });
    return () => controller.abort();
  }, [board.id, accountId]);

  async function leave() {
    const reason = obstacle?.();
    setError(reason ?? '');
    if (reason) return;
    setBusy(true);
    onSent?.(true);
    try { await callMembership(board.id, accountId, 'DELETE', AbortSignal.timeout(15_000)); }
    catch (failure) {
      if (!interrupted(failure)) onSent?.(false);
      setError(readable(failure));
      setBusy(false);
      return;
    }
    forgetLocally(accountId, board.id);
    onLeft();
  }

  return <Dialog title="Quitter le tableau" icon="boards" restoreFocus={restoreFocus} dismissible={!busy} onClose={close}>
    {membership?.canLeave ? <>
      <p className="dialog-subtitle">Vous n’aurez plus accès à « {board.name} ». Pour y revenir, il faudra une nouvelle invitation.</p>
      <dl className="leave-board">
        <dt>Effacé</dt>
        <dd>Votre favori, vos brouillons, vos post-it privés, vos notes de présentation, vos propositions dans les documents et votre suivi des commentaires. Les cartes qui vous sont confiées n’auront plus de responsable.</dd>
        <dt>Gardé</dt>
        <dd>Vos objets, commentaires, réactions et votes, toujours à votre nom.</dd>
      </dl>
    </> : membership ? <p className="dialog-subtitle" role="status">{membership.reason}</p>
      : !error && <p className="field-hint" role="status">Vérification de votre accès…</p>}
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="dialog-actions">
      <button type="button" className="button button-secondary" disabled={busy} onClick={close} autoFocus>{membership?.canLeave ? 'Annuler' : 'Fermer'}</button>
      {membership?.canLeave && <button type="button" className="button button-danger" disabled={busy} onClick={() => void leave()}>{busy ? 'Départ en cours…' : 'Quitter le tableau'}</button>}
    </div>
  </Dialog>;
}

/** La demande est peut-être arrivée : seule la réponse manque. */
const interrupted = (failure: unknown) => failure instanceof TypeError || (failure instanceof DOMException && failure.name === 'TimeoutError');

function readable(failure: unknown) {
  if (interrupted(failure)) return 'Connexion interrompue. Vérifiez votre réseau, puis réessayez.';
  return failure instanceof Error ? failure.message : 'Le service est indisponible. Réessayez.';
}
