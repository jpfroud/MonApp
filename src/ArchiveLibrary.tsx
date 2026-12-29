import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import type { ApiRequest, BoardSummary } from './model';
import { rich } from './i18n/rich';
import { locale, t } from './i18n/text.ts';

export type ArchivedBoard = { id: string; name: string; archivedAt: string; /** Salon où il reviendra ; absent, il revient pour son propriétaire seul. */ space?: { id: string; name: string } };
type ArchivePage = { boards: ArchivedBoard[]; nextCursor: string | null };
const shortDate = new Intl.DateTimeFormat(locale, { dateStyle: 'medium' });

export default function ArchiveLibrary({ request, room, openBoard }: { request: ApiRequest; /** Seulement les tableaux archivés depuis ce salon. */ room?: { id: string; name: string }; /** `outcome` : ce que la confirmation n’avait pas annoncé. */ openBoard: (id: string, outcome?: string) => void }) {
  const roomId = room?.id;
  const [page, setPage] = useState<ArchivePage | null>(null);
  const [trail, setTrail] = useState<string[]>([]);
  const [picked, setPicked] = useState<ArchivedBoard | null>(null);
  const [loading, setLoading] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [error, setError] = useState('');
  const [returnFocus, setReturnFocus] = useState(false);
  const read = useRef<AbortController | null>(null);
  const mutation = useRef<AbortController | null>(null);
  const source = useRef<HTMLButtonElement | null>(null);
  const cancel = useRef<HTMLButtonElement>(null);

  const load = useCallback(async (target: string[]) => {
    read.current?.abort();
    const controller = new AbortController();
    read.current = controller;
    setError('');
    setLoading(true);
    const params = new URLSearchParams({ limit: '20' });
    const cursor = target.at(-1);
    if (cursor) params.set('cursor', cursor);
    if (roomId) params.set('room', roomId);
    try {
      const result = await request<ArchivePage>(`/boards/archived?${params}`, 'GET', undefined, controller.signal);
      if (!controller.signal.aborted) { setPage(roomId ? { ...result, boards: result.boards.filter(board => board.space?.id === roomId) } : result); setTrail(target); }
    } catch (failure) {
      if (!controller.signal.aborted) { setPage(null); setError(failure instanceof Error ? failure.message : t('Les archives sont indisponibles.')); }
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, [request, roomId]);

  useEffect(() => {
    void load([]);
    return () => { read.current?.abort(); mutation.current?.abort(); };
  }, [load]);
  useEffect(() => {
    if (picked) cancel.current?.focus();
    else if (returnFocus) { source.current?.focus({ preventScroll: true }); setReturnFocus(false); }
  }, [picked, returnFocus]);

  async function restore(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!picked || mutation.current) return;
    const controller = new AbortController();
    mutation.current = controller;
    setRestoring(true);
    setError('');
    try {
      const { board } = await request<{ board: BoardSummary }>(`/boards/${encodeURIComponent(picked.id)}/restore`, 'POST',
        picked.space ? { returnToSpaceId: picked.space.id } : {}, controller.signal);
      if (!controller.signal.aborted) openBoard(board.id, picked.space && board.spaceId !== picked.space.id
        ? t('Le salon « {name} » n’a pas pu reprendre ce tableau. Il est revenu hors de tout salon, pour vous seul.', { name: picked.space.name }) : undefined);
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : t('La restauration est indisponible.'));
    } finally {
      if (mutation.current === controller) mutation.current = null;
      if (!controller.signal.aborted) setRestoring(false);
    }
  }

  const busy = loading || restoring;
  return <div className="archive-library">
    <p className="dialog-subtitle">{room ? t('Vos tableaux archivés depuis ce salon restent récupérables 90 jours. Chacun ne voit que les siens.') : t('Vous pouvez récupérer les tableaux que vous avez archivés depuis moins de 90 jours.')}</p>
    {error && <p className="form-error" role="alert">{error}</p>}
    {loading && <p className="dialog-subtitle" role="status">{t('Chargement des tableaux archivés…')}</p>}
    {page?.boards.length === 0 && <p className="dialog-subtitle">{t('Aucun tableau récupérable.')}</p>}
    {!!page?.boards.length && <ul className="archive-library-list" aria-label={t('Tableaux récupérables')}>{page.boards.map(board => <li key={board.id}>
      <span><strong>{board.name}</strong><small>{rich('Archivé le {date}', { date: <time dateTime={board.archivedAt}>{shortDate.format(new Date(board.archivedAt))}</time> })}{!room && board.space && ` · ${board.space.name}`}</small></span>
      <div><button type="button" className="text-button" aria-label={t('Ouvrir {name} en lecture seule', { name: board.name })} disabled={busy} onClick={() => openBoard(board.id)}>{t('Ouvrir')}</button>
      <button type="button" className="text-button" aria-label={t('Restaurer {name}', { name: board.name })} disabled={busy || picked !== null}
        onClick={event => { source.current = event.currentTarget; setPicked(board); setError(''); }}>{t('Restaurer')}</button></div>
    </li>)}</ul>}
    {picked && <form className="archive-library-confirm" onSubmit={restore}>
      <p>{picked.space ? t('Remettre «\u00a0{name}\u00a0» dans le salon «\u00a0{room}\u00a0» ? Les membres du salon y auront accès. Les autres personnes invitées ne reviennent pas.', { name: picked.name, room: picked.space.name })
        : t('Récupérer «\u00a0{name}\u00a0» comme tableau privé, hors de tout salon ? Vous pourrez ensuite choisir avec qui le partager.', { name: picked.name })}</p>
      <div className="button-row">
        <button ref={cancel} className="button button-secondary" type="button" disabled={restoring} onClick={() => { setPicked(null); setReturnFocus(true); setError(''); }}>{t('Annuler')}</button>
        <button className="button button-primary" type="submit" disabled={restoring}>{restoring ? t('Restauration…') : picked.space ? t('Restaurer dans le salon') : t('Restaurer en privé')}</button>
      </div>
    </form>}
    {!picked && <div className="button-row">
      {error && <button type="button" className="button button-secondary" disabled={busy} onClick={() => void load([])}>{t('Actualiser')}</button>}
      {trail.length > 0 && <button type="button" className="button button-secondary" disabled={busy} onClick={() => void load(trail.slice(0, -1))}>{t('Page précédente')}</button>}
      {page?.nextCursor && <button type="button" className="button button-secondary" disabled={busy} onClick={() => page.nextCursor && void load([...trail, page.nextCursor])}>{t('Page suivante')}</button>}
    </div>}
  </div>;
}
