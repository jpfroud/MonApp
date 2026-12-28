import { useCallback, useEffect, useState } from 'react';
import { errorText } from './error-text';
import { requestPrivateMode } from './facilitation/private-mode-api';
import type { ApiRequest, BoardSummary } from './model';
import { Dialog } from './ui';
import { plural, t } from './i18n/text.ts';

/** Archive un tableau. Pendant un mode privé, ce que chacun n’a pas encore révélé s’efface au serveur : la fenêtre le compte et le fait confirmer. */
export default function ArchiveDialog({ board, accountId, request, close, onArchive, canArchive }: {
  board: BoardSummary; accountId: string; request: ApiRequest; close: () => void; onArchive: () => void; canArchive: () => boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  /** Objets privés à perdre ; `null` : le serveur n’a pas répondu. */
  const [lost, setLost] = useState<number | null>();
  /** Nombre que la personne a accepté de perdre. */
  const [accepted, setAccepted] = useState<number | null>();
  const read = useCallback(async (signal: AbortSignal) => {
    const { round, notes, outlines } = await requestPrivateMode(board.id, accountId, signal);
    return round ? notes.length + outlines.length : 0;
  }, [accountId, board.id]);
  useEffect(() => {
    const reading = new AbortController();
    read(reading.signal).then(setLost, () => { if (!reading.signal.aborted) setLost(null); });
    return () => reading.abort();
  }, [read]);
  const confirmed = lost === 0 || lost !== undefined && accepted === lost;

  async function archive() {
    if (!confirmed) return;
    if (!canArchive()) { setError(t('Attendez la synchronisation avant d’archiver le tableau.')); return; }
    setBusy(true);
    setError('');
    try {
      // Quelqu’un a pu écrire depuis l’ouverture de cette fenêtre : le nouveau nombre se confirme aussi.
      const now = await read(new AbortController().signal).catch(() => null);
      if (now !== 0 && now !== lost) { setLost(now); return; }
      await request(`/boards/${encodeURIComponent(board.id)}`, 'DELETE', undefined, undefined, { 'X-Canevif-Account': accountId });
      onArchive();
    } catch (failure) { setError(errorText(failure)); }
    finally { setBusy(false); }
  }

  return <Dialog title={t('Archiver le tableau')} icon="archive" onClose={close}>
    <p className="dialog-subtitle">{t('« {name} » sera retiré de la liste de toutes les personnes qui y ont accès. Son accès général repassera à « Restreint ».', { name: board.name })}</p>
    {lost !== undefined && lost !== 0 && <div className="stack-form">
      <p className="form-error" role="alert">{lost === null ? t('Canevif n’a pas pu vérifier si un mode privé est en cours. Si c’est le cas, les objets privés de chacun seront effacés, sans retour possible.')
        : plural(lost, 'Un mode privé est en cours : {count} objet privé pas encore révélé sera effacé, sans retour possible. Restaurer le tableau ne le rendra pas.',
          'Un mode privé est en cours : {count} objets privés pas encore révélés seront effacés, sans retour possible. Restaurer le tableau ne les rendra pas.', { count: lost })}</p>
      <label className="confirm-loss"><input type="checkbox" checked={accepted === lost} disabled={busy} onChange={event => setAccepted(event.currentTarget.checked ? lost : undefined)}/>
        {lost === null ? t('Archiver quand même') : plural(lost, 'Archiver et perdre cet objet privé', 'Archiver et perdre ces {count} objets privés', { count: lost })}</label>
    </div>}
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="dialog-actions"><button type="button" className="button button-secondary" onClick={close} autoFocus>{t('Annuler')}</button>
      <button type="button" className="button button-danger" disabled={busy || !confirmed} onClick={() => void archive()}>{t('Confirmer l’archivage')}</button></div>
  </Dialog>;
}
