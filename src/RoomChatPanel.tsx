import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent, type RefObject } from 'react';
import './room-chat.css';
import { locale, plural, t } from './i18n/text.ts';

interface RoomChatMessage {
  id: string;
  cursor: number;
  userId: string;
  authorName: string;
  text: string;
  createdAt: string;
}

interface RoomChatPage {
  messages: RoomChatMessage[];
  nextBefore: number | null;
  nextAfter: number | null;
  oldestCursor: number | null;
  latestCursor: number;
  canWrite: boolean;
}

export interface RoomChatDraft {
  text: string;
  id: string | null;
}

interface Conversation {
  messages: RoomChatMessage[];
  nextBefore: number | null;
  oldestCursor: number | null;
  canWrite: boolean;
}

type Request = <T>(path: string, method?: string, body?: unknown, signal?: AbortSignal, headers?: Record<string, string>) => Promise<T>;

interface RoomChatProps {
  boardId: string;
  userId: string;
  canPost: boolean;
  connected: boolean;
  privateWorkshop: boolean;
  draft: RefObject<RoomChatDraft>;
  refresh: number;
  request: Request;
  onRead: () => void;
}

const messageLength = 1000;
const dateFormat = new Intl.DateTimeFormat(locale, { dateStyle: 'short', timeStyle: 'short' });

function statusOf(error: unknown): number | undefined {
  if (error instanceof Error && 'status' in error && typeof error.status === 'number') return error.status;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : t('La discussion est momentanément indisponible.');
}

export default function RoomChatPanel({ boardId, userId, canPost, connected, privateWorkshop, draft, refresh, request, onRead }: RoomChatProps) {
  const path = `/boards/${encodeURIComponent(boardId)}/room-chat`;
  const [conversation, setConversation] = useState<Conversation | null>(null);
  const [text, setText] = useState(() => draft.current.text);
  const [readError, setReadError] = useState('');
  const [sendError, setSendError] = useState('');
  const [denied, setDenied] = useState(false);
  const [sending, setSending] = useState(false);
  const [loadingEarlier, setLoadingEarlier] = useState(false);
  const [announcement, setAnnouncement] = useState('');
  const [atEnd, setAtEnd] = useState(true);
  const view = useRef<HTMLDivElement>(null);
  const preserveScroll = useRef<{ height: number; top: number } | null>(null);
  const readCursor = useRef<number | null>(null);
  const schedule = useRef<() => void>(() => {});
  const lifecycle = useRef<AbortController | null>(null);
  const sendInProgress = useRef(false);
  const blocked = useRef(false);
  const discard = useCallback(() => {
    draft.current = { text: '', id: null };
    setText('');
  }, [draft]);
  const deny = useCallback((error: unknown) => {
    blocked.current = true;
    discard();
    setConversation(null);
    setDenied(true);
    setReadError(messageOf(error));
  }, [discard]);
  const load = useCallback((controller: AbortController, query = '') => request<RoomChatPage>(`${path}${query}`, 'GET', undefined,
    AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]), { 'X-Canevif-Account': userId }), [path, request, userId]);

  useEffect(() => {
    const controller = new AbortController();
    lifecycle.current = controller;
    let timer: number | undefined;
    let reading = false;
    let pending = false;

    function queueRead() {
      if (controller.signal.aborted || blocked.current) return;
      pending = true;
      if (timer !== undefined || reading) return;
      timer = window.setTimeout(() => {
        timer = undefined;
        void read();
      }, readCursor.current === null ? 0 : 130);
    }

    async function read() {
      reading = true;
      pending = false;
      const initial = readCursor.current;
      let replace = initial === null;
      try {
        let page: RoomChatPage;
        try {
          page = await load(controller, initial === null ? '' : `?after=${initial}&limit=100`);
        } catch (error) {
          if (initial === null || statusOf(error) !== 409) throw error;
          page = await load(controller);
          replace = true;
        }
        const collected = page.messages;
        const nextBefore = page.nextBefore;
        while (page.nextAfter !== null && !controller.signal.aborted && !blocked.current) {
          page = await load(controller, `?after=${page.nextAfter}&limit=100`);
          collected.push(...page.messages);
        }
        if (controller.signal.aborted || blocked.current) return;
        readCursor.current = page.latestCursor;
        setReadError('');
        setConversation(current => {
          const floor = page.oldestCursor;
          const messages = replace ? collected : [...(current?.messages ?? []), ...collected];
          const before = replace ? nextBefore : current?.nextBefore ?? null;
          return {
            messages: floor === null ? [] : messages.filter(message => message.cursor >= floor),
            nextBefore: floor !== null && before !== null && before > floor ? before : null,
            oldestCursor: floor,
            canWrite: page.canWrite,
          };
        });
        if (!replace && collected.length) {
          const latest = collected[collected.length - 1];
          setAnnouncement(plural(collected.length, 'Nouveau message · dernier envoi de {name}, {date}.', '{count} nouveaux messages · dernier envoi de {name}, {date}.',
        { count: collected.length, name: latest.authorName, date: dateFormat.format(new Date(latest.createdAt)) }));
        }
        onRead();
      } catch (error) {
        if (controller.signal.aborted || blocked.current) return;
        if ([401, 403, 404].includes(statusOf(error) ?? 0)) deny(error);
        else setReadError(messageOf(error));
      } finally {
        reading = false;
        if (pending) queueRead();
      }
    }

    schedule.current = queueRead;
    window.addEventListener('focus', queueRead);
    queueRead();
    return () => {
      controller.abort();
      window.removeEventListener('focus', queueRead);
      if (timer !== undefined) window.clearTimeout(timer);
      lifecycle.current = null;
    };
  }, [deny, load, onRead]);

  useEffect(() => { schedule.current(); }, [refresh, connected, canPost]);

  function scrollToEnd() {
    if (view.current) view.current.scrollTop = view.current.scrollHeight;
    setAtEnd(true);
  }

  useLayoutEffect(() => {
    if (!view.current) return;
    const previous = preserveScroll.current;
    preserveScroll.current = null;
    if (previous) view.current.scrollTop = previous.top + view.current.scrollHeight - previous.height;
    else if (atEnd) view.current.scrollTop = view.current.scrollHeight;
  }, [conversation?.messages, atEnd]);

  async function loadEarlier() {
    const controller = lifecycle.current;
    const cursor = conversation?.nextBefore;
    if (!controller || cursor == null || loadingEarlier || blocked.current) return;
    setLoadingEarlier(true);
    try {
      const page = await load(controller, `?before=${cursor}`);
      if (controller.signal.aborted || blocked.current) return;
      if (view.current) preserveScroll.current = { height: view.current.scrollHeight, top: view.current.scrollTop };
      setConversation(current => {
        if (!current || current.nextBefore !== cursor || current.oldestCursor === null) return current;
        const floor = Math.max(current.oldestCursor, page.oldestCursor ?? page.latestCursor + 1);
        return {
          ...current,
          messages: [...page.messages, ...current.messages].filter(message => message.cursor >= floor),
          nextBefore: page.nextBefore !== null && page.nextBefore > floor ? page.nextBefore : null,
          oldestCursor: floor,
        };
      });
      setReadError('');
    } catch (error) {
      if (controller.signal.aborted || blocked.current) return;
      if ([401, 403, 404].includes(statusOf(error) ?? 0)) deny(error);
      else setReadError(messageOf(error));
    } finally {
      if (!controller.signal.aborted) setLoadingEarlier(false);
    }
  }

  async function send(event: FormEvent) {
    event.preventDefault();
    const controller = lifecycle.current;
    const current = draft.current;
    if (!controller || blocked.current || sendInProgress.current || !connected || !canPost || !conversation?.canWrite || !current.text.trim()) return;
    const attempt = { text: current.text, id: current.id ?? crypto.randomUUID() };
    draft.current = attempt;
    sendInProgress.current = true;
    setSending(true);
    setSendError('');
    try {
      await request(path, 'POST', attempt, AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]), { 'X-Canevif-Account': userId });
      if (controller.signal.aborted || blocked.current) return;
      discard();
      scrollToEnd();
      schedule.current();
    } catch (error) {
      if (controller.signal.aborted || blocked.current) return;
      const status = statusOf(error);
      if (status === 410) discard();
      setSendError(status === undefined || status >= 500 ? t('Envoi à confirmer. Réessayez pour vérifier le même message.') : messageOf(error));
      schedule.current();
    } finally {
      sendInProgress.current = false;
      if (!controller.signal.aborted) setSending(false);
    }
  }

  return <div className="room-chat">
    {privateWorkshop && !denied && <p className="room-chat-scope">{t('Les messages de la discussion restent visibles par les membres du tableau pendant la réflexion privée.')}</p>}
    {!connected && !denied && <p className="room-chat-scope" role="status">{t('Connexion au tableau en cours. Les envois reprendront après reconnexion.')}</p>}
    {readError && <div className="room-chat-problem"><p role="alert">{readError}</p>{!denied && <button type="button" className="text-button" onClick={() => schedule.current()}>{t('Actualiser')}</button>}</div>}
    {!denied && <div className="room-chat-history" ref={view} onScroll={event => {
      const element = event.currentTarget;
      setAtEnd(element.scrollHeight - element.clientHeight - element.scrollTop < 28);
    }}>
      {conversation?.nextBefore != null && <button type="button" className="text-button room-chat-earlier" onClick={() => void loadEarlier()} disabled={loadingEarlier}>{t('Messages précédents')}</button>}
      <div role="log" aria-label={t('Messages de la discussion')} aria-live="off">
        {conversation?.messages.length === 0 && <p className="panel-empty">{t('Aucun message pour le moment.')}</p>}
        {!conversation && !readError && <p className="panel-empty" role="status">{t('Chargement des messages…')}</p>}
        {!!conversation?.messages.length && <ol className="room-chat-messages">{conversation.messages.map(message => <li className="room-chat-message" data-own={message.userId === userId} key={message.cursor}>
          <div><strong>{message.authorName}</strong><time dateTime={message.createdAt}>{dateFormat.format(new Date(message.createdAt))}</time></div>
          <p>{message.text}</p>
        </li>)}</ol>}
      </div>
    </div>}
    <p className="sr-only" role="status">{announcement}</p>
    {!atEnd && !denied && <button type="button" className="text-button room-chat-latest" onClick={scrollToEnd}>{t('Derniers messages')}</button>}
    {canPost && conversation?.canWrite && !denied && <form className="comment-compose room-chat-compose" onSubmit={send}>
      <label className="sr-only" htmlFor="room-chat-text">{t('Message')}</label>
      <textarea id="room-chat-text" value={text} placeholder={t('Écrire un message…')} maxLength={messageLength} rows={2} readOnly={sending} onChange={event => {
        const value = event.currentTarget.value;
        draft.current = { text: value, id: null };
        setText(value);
        setSendError('');
      }}/>
      {sendError && <p className="form-error" role="alert">{sendError}</p>}
      <div className="comment-compose-actions"><button type="submit" className="button button-primary" disabled={!connected || sending || !text.trim()}>{sending ? t('Envoi…') : t('Envoyer')}</button></div>
    </form>}
  </div>;
}
