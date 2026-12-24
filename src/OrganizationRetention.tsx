import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import SettingsBlock from './admin/shared';
import './organization-retention.css';
import { locale, t } from './i18n/text.ts';

type BoardState = 'held' | 'active' | 'expired' | 'recoverable';
type Archive = {
  id: string;
  /** Nul : un tableau que la personne qui administre ne peut pas ouvrir. */
  name: string | null;
  archivedAt: string | null;
  recoveryDeadline: string | null;
  heldAt: string | null;
  version: number;
  state: BoardState;
};
type Page = { boards: Archive[]; nextCursor: string | null };
type Proposal = { board: Archive; held: boolean };
type Feedback = { message: string; error?: boolean };

interface Props {
  path: string;
  request: <T>(path: string, signal?: AbortSignal, method?: string, body?: unknown) => Promise<T>;
  onVerifyIdentity?: (button: HTMLButtonElement) => void;
  /** Lever un gel est réservé au propriétaire de l’espace. */
  mayRelease?: boolean;
}

const boardName = ({ name }: Archive) => name ?? t('Tableau que vous ne pouvez pas ouvrir');

const states: Record<BoardState, string> = {
  held: t('Sous gel'), active: t('Actif'), expired: t('Restauration expirée'), recoverable: t('Récupérable'),
};
const dateFormat = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' });

function validDate(value: string | null) {
  return value === null || typeof value === 'string' && Number.isFinite(Date.parse(value));
}

function validArchive(board: Archive) {
  return board && typeof board.id === 'string' && (typeof board.name === 'string' || board.name === null)
    && Number.isSafeInteger(board.version) && board.version >= 0
    && Object.hasOwn(states, board.state) && validDate(board.archivedAt) && validDate(board.recoveryDeadline) && validDate(board.heldAt);
}

function RetentionDate({ value }: { value: string }) {
  return <time dateTime={value}>{dateFormat.format(new Date(value))} UTC</time>;
}

function statusOf(error: unknown) {
  return typeof error === 'object' && error !== null && 'status' in error ? error.status : undefined;
}

function codeOf(error: unknown) {
  return typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined;
}

function RetentionContent({ path, request, onVerifyIdentity, mayRelease = true }: Props) {
  const [page, setPage] = useState<Page>();
  const [history, setHistory] = useState<string[]>([]);
  const [proposal, setProposal] = useState<Proposal>();
  const [feedback, setFeedback] = useState<Feedback>();
  const [needsProof, setNeedsProof] = useState(false);
  const [activity, setActivity] = useState<'load' | 'save' | null>('load');
  const running = useRef<AbortController | null>(null);
  const refresh = useRef<HTMLButtonElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const origin = useRef<HTMLButtonElement | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const inventory = useRef<HTMLUListElement>(null);
  const paginationFocus = useRef(false);
  const confirmationFocus = useRef(false);
  const confirmationHint = useId();
  const proposedRow = proposal && page?.boards.find(board => board.id === proposal.board.id);
  const proposalCurrent = !!proposedRow && proposedRow.version === proposal?.board.version;
  const confirmation = proposal?.held ? t('Confirmer le gel') : t('Confirmer la levée du gel');

  const perform = useCallback(async (nextHistory: string[], change?: Proposal, passive = false) => {
    if (running.current) return;
    const controller = new AbortController();
    running.current = controller;
    setActivity(change ? 'save' : 'load');
    if (!passive) setFeedback(undefined);
    let result: Feedback | undefined;

    async function read(cursor?: string) {
      const query = new URLSearchParams({ limit: '20' });
      if (cursor) query.set('cursor', cursor);
      const data = await request<Page>(`${path}?${query}`, controller.signal);
      controller.signal.throwIfAborted();
      if (!data || !Array.isArray(data.boards) || data.boards.length > 20
        || data.boards.some(board => !validArchive(board) || board.state === 'active')
        || data.nextCursor !== null && typeof data.nextCursor !== 'string') throw new Error(t('La liste reçue est illisible.'));
      return data;
    }

    try {
      if (change) {
        try {
          const { board: updated } = await request<{ board: Archive }>(`${path}/${encodeURIComponent(change.board.id)}`,
            controller.signal, 'PUT', { held: change.held, expectedVersion: change.board.version });
          controller.signal.throwIfAborted();
          if (!validArchive(updated) || updated.id !== change.board.id || updated.version !== change.board.version + 1
            || (updated.state === 'held') !== change.held) throw new Error(t('Réponse de gel inattendue.'));
          result = { message: change.held ? t('Gel appliqué. La décision figure dans le journal d’audit.')
            : t('Gel levé. La décision figure dans le journal d’audit.') };
        } catch (failure) {
          controller.signal.throwIfAborted();
          const status = statusOf(failure);
          if (status === 401 || status === 403 || status === 404 && codeOf(failure) !== 'board_not_found') throw failure;
          result = { error: true, message: status === 409
            ? t('L’état du gel a changé. Vérifiez la liste avant de confirmer une nouvelle action.')
            : status === 404 ? t('Ce tableau est devenu indisponible. La liste a été actualisée.')
            : t('Le changement de gel reste à confirmer. Vérifiez l’état dans la liste avant de réessayer.') };
        }
        setProposal(undefined);
      }
      let next = await read(nextHistory.at(-1));
      if (!next.boards.length && nextHistory.length) {
        nextHistory = [];
        next = await read();
      }
      controller.signal.throwIfAborted();
      setPage(next);
      setHistory(nextHistory);
      setNeedsProof(false);
      if (result) setFeedback(result);
    } catch (failure) {
      if (controller.signal.aborted) return;
      const status = statusOf(failure);
      const code = codeOf(failure);
      setPage(undefined);
      setHistory([]);
      setProposal(undefined);
      setNeedsProof(code === 'organization_sso_required');
      setFeedback({ error: true, message: code === 'organization_sso_required' ? t('Vérifiez votre identité d’organisation pour consulter les archives.')
        : code === 'board_retention_account_changed' || status === 401 ? t('Reconnectez-vous au compte de l’organisation.')
        : status === 403 || status === 404 ? t('Les archives de cette organisation sont indisponibles pour votre compte.')
        : result && !result.error ? `${result.message} ${t('L’actualisation de la liste est indisponible.')}`
        : t('La liste des archives est momentanément indisponible.') });
    } finally {
      if (running.current === controller) {
        running.current = null;
        setActivity(null);
      }
    }
  }, [path, request]);

  useEffect(() => {
    void perform([]);
    return () => {
      running.current?.abort();
      running.current = null;
    };
  }, [perform]);

  useEffect(() => {
    function revalidate() { if (!document.hidden) void perform(history, undefined, true); }
    window.addEventListener('focus', revalidate);
    window.addEventListener('online', revalidate);
    document.addEventListener('visibilitychange', revalidate);
    return () => {
      window.removeEventListener('focus', revalidate);
      window.removeEventListener('online', revalidate);
      document.removeEventListener('visibilitychange', revalidate);
    };
  }, [history, perform]);

  useLayoutEffect(() => {
    if (activity) return;
    if (proposal) {
      if (!proposalCurrent) {
        setProposal(undefined);
        setFeedback({ error: true, message: t('L’état du gel a changé. Vérifiez la liste avant de confirmer une nouvelle action.') });
      } else if (confirmationFocus.current) {
        confirmationFocus.current = false;
        cancel.current?.focus();
      }
    } else if (origin.current) {
      const button = origin.current.isConnected ? origin.current : refresh.current;
      origin.current = null;
      button?.focus();
    } else if (paginationFocus.current) {
      paginationFocus.current = false;
      inventory.current?.scrollTo(0, 0);
      (page ? heading.current : refresh.current)?.focus();
    }
  }, [activity, page, proposal, proposalCurrent]);

  function navigate(nextHistory: string[]) {
    paginationFocus.current = true;
    void perform(nextHistory);
  }

  return <div className="workspace-details-content organization-retention">
    <p className="workspace-help">{t('Consultez les archives de l’organisation et les tableaux restaurés toujours sous gel. Le gel protège les pièces jointes et versions encore stockées. Le délai de restauration reste celui de l’archive.')}</p>
    {activity && <p className="workspace-help" role="status">{activity === 'save' ? t('Enregistrement de la décision…') : t('Actualisation des archives…')}</p>}
    {feedback && <p className={feedback.error ? 'workspace-error' : 'workspace-help'} role={feedback.error ? 'alert' : 'status'}>{feedback.message}</p>}
    {needsProof && onVerifyIdentity && <button className="button button-secondary workspace-fit" type="button"
      onClick={event => onVerifyIdentity(event.currentTarget)}>{t('Vérifier mon identité')}</button>}
    {page && <div className="organization-retention-inventory" aria-busy={activity !== null}>
      <h3 ref={heading} tabIndex={-1}>{t('Tableaux à conserver')}</h3>
      {!page.boards.length && <p className="workspace-help">{t('Aucune archive ni tableau sous gel.')}</p>}
      {!!page.boards.length && <ul ref={inventory} role="list" aria-label={t('Archives et tableaux sous gel')}>
        {page.boards.map(board => {
          const held = board.state === 'held';
          const selected = proposal?.board.id === board.id;
          const action = held ? t('Lever le gel') : t('Appliquer un gel');
          return <li key={board.id}>
            <div className="organization-retention-entry">
              <div className="organization-retention-title">
                <strong>{boardName(board)}</strong>
                <span className="workspace-badge" data-state={board.state}>{states[board.state]}</span>
              </div>
              <dl className="organization-retention-facts">
                <div><dt>{t('Référence')}</dt><dd><span title={board.id}>{board.id.slice(0, 8)}</span></dd></div>
                {board.archivedAt
                  ? <div><dt>{t('Archivé le')}</dt><dd><RetentionDate value={board.archivedAt}/></dd></div>
                  : <div><dt>{t('Tableau')}</dt><dd>{t('Restauré')}</dd></div>}
                {board.recoveryDeadline && <div><dt>{t('Échéance de restauration')}</dt><dd><RetentionDate value={board.recoveryDeadline}/></dd></div>}
                {board.heldAt && <div><dt>{t('Sous gel depuis')}</dt><dd><RetentionDate value={board.heldAt}/></dd></div>}
              </dl>
              {held && !mayRelease ? <p className="workspace-help">{t('Seul le propriétaire de l’espace lève un gel.')}</p> : <button className="button button-secondary workspace-fit" type="button" disabled={activity !== null || !!proposal}
                aria-label={`${action} · ${boardName(board)} · ${board.id.slice(0, 8)}`} onClick={event => {
                  origin.current = event.currentTarget;
                  confirmationFocus.current = true;
                  setFeedback(undefined);
                  setProposal({ board, held: !held });
                }}>{action}</button>}
              {selected && proposalCurrent && <div className="workspace-confirmation" role="group" aria-label={confirmation} aria-describedby={confirmationHint}
                onKeyDown={event => {
                  if (activity || event.key !== 'Escape') return;
                  event.stopPropagation();
                  setProposal(undefined);
                }}>
                <p id={confirmationHint}>{proposal.held
                  ? t('Appliquer un gel à « {name} » pour protéger ses pièces jointes et versions encore stockées ?', { name: boardName(board) })
                  : t('Lever le gel de « {name} » ? La maintenance pourra supprimer les pièces jointes et versions arrivées à échéance.', { name: boardName(board) })}</p>
                <div className="workspace-actions">
                  <button ref={cancel} className="button button-secondary" type="button" disabled={activity !== null}
                    onClick={() => setProposal(undefined)}>{t('Annuler')}</button>
                  <button className="button button-primary" type="button" disabled={activity !== null}
                    onClick={() => void perform(history, proposal)}>{confirmation}</button>
                </div>
              </div>}
            </div>
          </li>;
        })}
      </ul>}
    </div>}
    <div className="workspace-actions">
      <button ref={refresh} className="button button-secondary" type="button" disabled={activity !== null || !!proposal}
        onClick={() => navigate([])}>{t('Actualiser les archives')}</button>
      {page && <div role="group" aria-label={t('Pages des archives')} className="workspace-actions">
        <button className="button button-secondary" type="button" disabled={activity !== null || !!proposal || !history.length}
          onClick={() => navigate(history.slice(0, -1))}>{t('Page précédente')}</button>
        <button className="button button-secondary" type="button" disabled={activity !== null || !!proposal || !page.nextCursor}
          onClick={() => page.nextCursor && navigate([...history, page.nextCursor])}>{t('Page suivante')}</button>
      </div>}
    </div>
  </div>;
}

export default function OrganizationRetention(props: Props) {
  return <SettingsBlock title={t('Rétention et gel des archives')}>
    <RetentionContent key={props.path} {...props}/>
  </SettingsBlock>;
}
