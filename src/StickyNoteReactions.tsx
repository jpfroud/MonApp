import { useEffect, useRef, useState } from 'react';
import { reactionChoices } from './BoardReactions';
import type { ApiRequest, ReactionKind } from './model';
import './sticky-note-reactions.css';

type State = { createdRevision: number; writable: boolean; reactions: { kind: ReactionKind; count: number; mine?: boolean }[] };
type Props = {
  boardId: string;
  accountId: string;
  objectId: string;
  observedRevision: number;
  request: ApiRequest;
  connection: WebSocket;
  toggleCurrent?: boolean;
};

export default function StickyNoteReactions({ boardId, accountId, objectId, observedRevision, request, connection, toggleCurrent }: Props) {
  const [state, setState] = useState<State>();
  const [refresh, setRefresh] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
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
    void request<State>(`${path}?revision=${observedRevision}`, 'GET', undefined, signal, { 'X-MonApp-Account': accountId }).then(next => {
      if (!read.signal.aborted) setState(next);
    }, failure => {
      if (read.signal.aborted) return;
      setState(undefined);
      setError(failure instanceof Error ? failure.message : 'Les réactions de ce post-it sont indisponibles.');
    });
    return () => read.abort();
  }, [accountId, busy, observedRevision, path, refresh, request]);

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
        setError(failure instanceof Error ? failure.message : 'La réaction n’a pas pu être confirmée.');
      }
    } finally {
      if (write.current === controller) write.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  const count = state?.reactions.reduce((total, item) => total + item.count, 0) ?? 0;
  return <>
    {error && <p className="form-error" role="alert">{error} <button type="button" className="text-button" onClick={() => {
      setError('');
      setRefresh(previous => previous + 1);
    }}>Réessayer</button></p>}
    {!state && !error && <p className="field-hint" role="status">Chargement des réactions…</p>}
    {state && <>
      <p className="field-hint" role="status">{count} {count === 1 ? 'réaction' : 'réactions'}</p>
      <ul className="sticky-note-reactions" aria-label="Réactions et compteurs">
        {reactionChoices.map(({ kind, emoji, label }) => {
          const reaction = state.reactions.find(item => item.kind === kind);
          const total = reaction?.count ?? 0;
          if (!state.writable && total === 0) return null;
          const content = <><span className="reaction-choice-emoji" aria-hidden="true">{emoji}</span><span>{label}</span><strong>{total}</strong></>;
          return <li key={kind}>{state.writable
            ? <button className="sticky-note-reaction" type="button" aria-pressed={reaction?.mine === true} aria-disabled={busy}
              onClick={() => void toggle(kind, reaction?.mine !== true)}>{content}</button>
            : <span className="sticky-note-reaction">{content}</span>}</li>;
        })}
      </ul>
    </>}
  </>;
}
