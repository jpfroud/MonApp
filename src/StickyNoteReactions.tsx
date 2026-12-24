import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { reactionChoices } from './BoardReactions';
import type { ApiRequest, ReactionKind } from './model';
import { ReactionPeople } from './StickyReactionNames';
import type { StickyReaction } from './sticky-reaction-names';
import './sticky-note-reactions.css';
import { plural, t } from './i18n/text.ts';

type State = { createdRevision: number; writable: boolean; reactions: StickyReaction[];
  /** Post-it révélé sans auteur : les nombres seulement. */
  namesHidden?: boolean };
type Props = {
  boardId: string;
  accountId: string;
  objectId: string;
  observedRevision: number;
  request: ApiRequest;
  connection: WebSocket;
  toggleCurrent?: boolean;
  /** Le serveur nomme les personnes. */
  named?: boolean;
  compact?: boolean;
};

export default function StickyNoteReactions({ boardId, accountId, objectId, observedRevision, request, connection, toggleCurrent, named, compact }: Props) {
  const [state, setState] = useState<State>();
  const [refresh, setRefresh] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const id = useId();
  const write = useRef<AbortController | null>(null);
  const path = `/boards/${encodeURIComponent(boardId)}/sticky-reactions/${encodeURIComponent(objectId)}`;

  useEffect(() => {
    function update(event: MessageEvent) {
      if (typeof event.data !== 'string' || !event.data.startsWith('{"type":"sticky-reactions-changed",')) return;
      try {
        if (JSON.parse(event.data).objectId === objectId) setRefresh(previous => previous + 1);
      } catch { /* An unrecognized notice cannot affect the current count. */ }
    }
    connection.addEventListener('message', update);
    if (connection.readyState === WebSocket.OPEN) connection.send(JSON.stringify({ type: 'sticky-reactions-watch', objectId }));
    return () => {
      connection.removeEventListener('message', update);
      if (connection.readyState === WebSocket.OPEN) connection.send('{"type":"sticky-reactions-watch","objectId":null}');
    };
  }, [connection, objectId]);
  useEffect(() => () => write.current?.abort(), []);
  useEffect(() => {
    if (busy) return;
    const read = new AbortController();
    const signal = AbortSignal.any([read.signal, AbortSignal.timeout(8_000)]);
    void request<State>(`${path}?revision=${observedRevision}${named ? '&names=1' : ''}`, 'GET', undefined, signal, { 'X-MonApp-Account': accountId }).then(next => {
      if (!read.signal.aborted) setState(next);
    }, failure => {
      if (read.signal.aborted) return;
      setState(undefined);
      setError(failure instanceof Error ? failure.message : t('Les réactions de ce post-it sont indisponibles.'));
    });
    return () => read.abort();
  }, [accountId, busy, named, observedRevision, path, refresh, request]);

  async function toggle(kind: ReactionKind, present: boolean) {
    if (!state?.writable || write.current) return;
    const controller = new AbortController();
    write.current = controller;
    setBusy(true);
    setError('');
    try {
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(8_000)]);
      if (toggleCurrent) {
        await request(path, 'PATCH', { kind, observedRevision }, signal, { 'X-MonApp-Account': accountId });
      } else {
        const next = await request<State>(path, 'PUT', { kind, present, createdRevision: state.createdRevision }, signal,
          { 'X-MonApp-Account': accountId });
        if (!controller.signal.aborted) setState(next);
      }
    } catch (failure) {
      if (!controller.signal.aborted) {
        setState(undefined);
        setError(failure instanceof Error ? failure.message : t('La réaction n’a pas pu être confirmée.'));
      }
    } finally {
      if (write.current === controller) write.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  const people = reactionChoices.flatMap(({ kind, emoji }) => {
    const reaction = named && state?.reactions.find(item => item.kind === kind);
    return reaction && reaction.names ? [{ kind, emoji, id: `${id}-${kind}`, names: <ReactionPeople reaction={reaction} shown={compact ? 4 : undefined}/> }] : [];
  });
  const count = state?.reactions.reduce((total, item) => total + item.count, 0) ?? 0;
  return <>
    {error && <p className="form-error" role="alert">{error} <button type="button" className="text-button" onClick={() => {
      setError('');
      setRefresh(previous => previous + 1);
    }}>{t('Réessayer')}</button></p>}
    {!state && !error && <p className="field-hint" role="status">{t('Chargement des réactions…')}</p>}
    {state && <>
      <p className={compact ? 'sr-only' : 'field-hint'} role="status">{plural(count, '1 réaction', '{count} réactions', { count })}</p>
      <ul className={`sticky-note-reactions${compact ? ' sticky-note-reactions--compact' : ''}`} aria-label={t('Réactions et compteurs')}>
        {reactionChoices.map(({ kind, emoji, label }) => {
          const reaction = state.reactions.find(item => item.kind === kind);
          const total = reaction?.count ?? 0;
          if (!state.writable && total === 0) return null;
          const signed = people.find(item => item.kind === kind);
          const content = <><span className="reaction-choice-emoji" aria-hidden="true">{emoji}</span><span className={compact ? 'sr-only' : undefined}>{label}</span><strong data-empty={total === 0 || undefined}>{total}</strong></>;
          return <li key={kind}>{state.writable
            ? <button className="sticky-note-reaction" type="button" aria-pressed={reaction?.mine === true} aria-disabled={busy}
              aria-describedby={signed?.id} title={compact ? label : undefined} onClick={() => void toggle(kind, reaction?.mine !== true)}>{content}</button>
            : <span className="sticky-note-reaction">{content}</span>}
            {!compact && signed && <span id={signed.id} className="sticky-note-reactions__names">{signed.names}</span>}</li>;
        })}
      </ul>
      {compact && people.length > 0 ? <div className="sticky-note-reactions__people">
        {people.map(({ kind, emoji, id: rowId, names }) => <p key={kind}><span aria-hidden="true">{emoji}</span> <span id={rowId}>{names}</span></p>)}
      </div> : named && state.writable && !state.namesHidden && <p className="sticky-note-reactions__names">{t('Les membres du tableau voient qui a réagi.')}</p>}
      {state.namesHidden && <p className="sticky-note-reactions__names">{t('Post-it sans auteur : les noms restent cachés.')}</p>}
    </>}
  </>;
}

export function StickyReactionPicker({ anchor, close, ...props }: Props & {
  anchor: HTMLButtonElement;
  close: (restoreFocus: boolean) => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const closeRef = useRef(close);
  closeRef.current = close;
  useLayoutEffect(() => {
    const panel = root.current!;
    const toolbar = anchor.closest('.monapp-canvas__selection-toolbar');
    const canvas = toolbar?.closest('.monapp-canvas')?.querySelector<HTMLCanvasElement>('.monapp-canvas__surface');
    function place() {
      if (!anchor.isConnected || (toolbar && !toolbar.hasAttribute('data-positioned')) || !anchor.getClientRects().length) {
        closeRef.current(true);
        return;
      }
      const gap = 8;
      const trigger = anchor.getBoundingClientRect();
      const bounds = panel.getBoundingClientRect();
      const above = trigger.top - bounds.height - gap;
      const below = trigger.bottom + gap;
      // Ouverte au survol, la palette se place au-dessus : elle cacherait sinon la note à laquelle on réagit.
      const preferBelow = !anchor.classList.contains('note-reaction-button');
      const top = above < gap || preferBelow && below + bounds.height <= window.innerHeight - gap ? below : above;
      panel.style.top = `${Math.max(gap, Math.min(top, window.innerHeight - bounds.height - gap))}px`;
      panel.style.left = `${Math.max(gap, Math.min(trigger.left + (trigger.width - bounds.width) / 2, window.innerWidth - bounds.width - gap))}px`;
    }
    function outside(event: Event) {
      if (event.target instanceof Node && !panel.contains(event.target) && !anchor.contains(event.target)) closeRef.current(false);
    }
    place();
    panel.focus({ preventScroll: true });
    const sizes = new ResizeObserver(place);
    sizes.observe(panel);
    sizes.observe(anchor);
    const position = new MutationObserver(place);
    if (toolbar) position.observe(toolbar, { attributes: true, attributeFilter: ['style', 'data-positioned'] });
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('focusin', outside, true);
    window.addEventListener('resize', place);
    return () => {
      const hadFocus = panel.contains(document.activeElement);
      sizes.disconnect();
      position.disconnect();
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('focusin', outside, true);
      window.removeEventListener('resize', place);
      // An access or session change can remove the picker while it still owns focus.
      if (hadFocus) requestAnimationFrame(() => {
        if (document.activeElement !== document.body) return;
        if (anchor.isConnected && !anchor.disabled && getComputedStyle(anchor).visibility === 'visible') anchor.focus({ preventScroll: true });
        else if (canvas?.isConnected) canvas.focus({ preventScroll: true });
      });
    };
  }, [anchor]);

  return createPortal(<div ref={root} className="sticky-reaction-picker" role="dialog" aria-label={t('Réactions du post-it')} tabIndex={-1}
    data-block-canvas-shortcuts onKeyDown={event => {
      event.stopPropagation();
      if (event.key === 'Escape') {
        event.preventDefault();
        close(true);
      }
    }}>
    <StickyNoteReactions {...props} compact/>
  </div>, document.body);
}
