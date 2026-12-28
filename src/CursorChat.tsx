import { memo, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type Ref } from 'react';
import type { BoardView, CursorChatUpdate, CursorOverlay, Point } from './model';
import { t } from './i18n/text.ts';

export type CursorBubble = CursorChatUpdate & { expiresAt: number };
export type CursorChatLayerHandle = { position: (view: BoardView) => void };

const idleDuration = 8000;

export function useCursorChat(socket: { current: WebSocket | null }, view: { current: BoardView }) {
  const [allowed, setAllowed] = useState(false);
  const [draft, setDraft] = useState<string | null>(null);
  const [messages, setMessages] = useState<CursorBubble[]>([]);
  const epoch = useRef<string | null>(null);
  const pointer = useRef<Point | null>(null);
  const pending = useRef('');
  const sendTimer = useRef(0);
  const idleTimer = useRef(0);
  const eraseTimer = useRef(0);

  const clearTimers = useCallback(() => {
    window.clearTimeout(sendTimer.current);
    window.clearTimeout(idleTimer.current);
    window.clearTimeout(eraseTimer.current);
    sendTimer.current = 0;
    idleTimer.current = 0;
    eraseTimer.current = 0;
  }, []);
  useEffect(() => clearTimers, [clearTimers]);

  const send = useCallback((text: string) => {
    const connection = socket.current;
    if (!epoch.current || connection?.readyState !== WebSocket.OPEN || (text && connection.bufferedAmount > 32_768)) return;
    if (!text) {
      connection.send(JSON.stringify({ type: 'cursor-chat', epoch: epoch.current, text: '' }));
      return;
    }
    const point = pointer.current ?? view.current;
    connection.send(JSON.stringify({ type: 'cursor-chat', epoch: epoch.current, text, x: point.x, y: point.y }));
  }, [socket, view]);

  const discard = useCallback(() => {
    clearTimers();
    pending.current = '';
    setDraft(null);
  }, [clearTimers]);

  const close = useCallback(() => {
    discard();
    send('');
  }, [discard, send]);

  const open = useCallback(() => {
    if (!epoch.current || socket.current?.readyState !== WebSocket.OPEN) return false;
    setDraft(current => current ?? '');
    window.clearTimeout(idleTimer.current);
    idleTimer.current = window.setTimeout(close, idleDuration);
    return true;
  }, [close, socket]);

  const update = useCallback((text: string, transmit = true) => {
    if (!epoch.current) return;
    setDraft(text);
    window.clearTimeout(eraseTimer.current);
    eraseTimer.current = 0;
    window.clearTimeout(idleTimer.current);
    if (!transmit) {
      window.clearTimeout(sendTimer.current);
      sendTimer.current = 0;
      return;
    }
    pending.current = text.trim();
    idleTimer.current = window.setTimeout(close, idleDuration);
    if (!pending.current) {
      window.clearTimeout(sendTimer.current);
      sendTimer.current = 0;
      send('');
    } else if (!sendTimer.current) {
      sendTimer.current = window.setTimeout(() => {
        sendTimer.current = 0;
        send(pending.current);
      }, 120);
    }
  }, [close, send]);

  const submit = useCallback(() => {
    if (!epoch.current) return;
    clearTimers();
    const text = pending.current;
    pending.current = '';
    setDraft('');
    send(text);
    if (text) {
      eraseTimer.current = window.setTimeout(() => {
        eraseTimer.current = 0;
        send('');
      }, 750);
    }
    idleTimer.current = window.setTimeout(close, idleDuration);
  }, [clearTimers, close, send]);

  const applyPolicy = useCallback((next: string | null) => {
    if (next === epoch.current) return;
    epoch.current = next;
    setAllowed(!!next);
    discard();
  }, [discard]);

  const clearMessages = useCallback(() => setMessages(current => current.length ? [] : current), []);
  const reset = useCallback(() => {
    applyPolicy(null);
    clearMessages();
    pointer.current = null;
  }, [applyPolicy, clearMessages]);
  const movePointer = useCallback((point: Point) => { pointer.current = point; }, []);

  const receive = useCallback((updates: CursorChatUpdate[], removed: string[]) => {
    const at = performance.now();
    setMessages(current => {
      const next = new Map(current.filter(item => item.expiresAt > at).map(item => [item.id, item]));
      for (const id of removed) next.delete(id);
      for (const item of updates) if (item.ttlMs > 0) next.set(item.id, { ...item, expiresAt: at + Math.min(item.ttlMs, idleDuration) });
      return [...next.values()];
    });
  }, []);

  useEffect(() => {
    if (!messages.length) return;
    const expiry = Math.min(...messages.map(item => item.expiresAt));
    const timer = window.setTimeout(() => {
      setMessages(current => current.filter(item => item.expiresAt > performance.now()));
    }, Math.max(1, Math.ceil(expiry - performance.now())));
    return () => window.clearTimeout(timer);
  }, [messages]);

  return { allowed, draft, messages, open, close, update, submit, applyPolicy, clearMessages, reset, movePointer, receive };
}

export const CursorChatLayer = memo(function CursorChatLayer({ messages, cursors, view, jump, ref }: {
  messages: CursorBubble[];
  /** La bulle suit le curseur tel qu’il se voit, à la même heure. */
  cursors?: CursorOverlay;
  view: { current: BoardView };
  jump: (point: Point) => void;
  ref: Ref<CursorChatLayerHandle>;
}) {
  const layer = useRef<HTMLDivElement>(null);
  const elements = useRef(new Map<string, HTMLButtonElement>());
  const dimensions = useRef({ width: 0, height: 0, left: 0 });
  const currentMessages = useRef(messages);
  currentMessages.current = messages;

  const drawnAt = useRef(0);

  const position = useCallback(({ x, y, zoom }: BoardView) => {
    const { width, height, left: covered } = dimensions.current;
    for (const message of currentMessages.current) {
      const bubble = elements.current.get(message.id);
      if (!bubble || !width || !height) continue;
      const place = cursors?.shown?.(message.userId, drawnAt.current)?.place ?? message;
      const left = Math.max(covered + 6, Math.min(width - 176, (place.x - x) * zoom + width / 2 + 12));
      const top = Math.max(6, Math.min(height - 158, (place.y - y) * zoom + height / 2 + 12));
      bubble.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
    }
  }, [cursors]);
  useEffect(() => {
    if (!cursors) return;
    const follow = (now: number) => { drawnAt.current = now; position(view.current); };
    cursors.drawn = follow;
    return () => { if (cursors.drawn === follow) cursors.drawn = undefined; };
  }, [cursors, position, view]);

  useImperativeHandle(ref, () => ({ position }), [position]);
  useLayoutEffect(() => {
    const element = layer.current;
    if (!element) return;
    function resize() {
      const { clientWidth: width, clientHeight: height } = element!;
      // Une barre d’outils debout, à gauche, cacherait la bulle ; en bas de l’écran d’un téléphone, la marge basse suffit.
      const bar = document.querySelector('.board-toolbar')?.getBoundingClientRect(), own = element!.getBoundingClientRect();
      const left = bar && bar.height > bar.width ? Math.max(0, bar.right - own.left) : 0;
      dimensions.current = { width, height, left: left < width / 2 ? left : 0 };
      position(view.current);
    }
    const observer = new ResizeObserver(resize);
    observer.observe(element);
    resize();
    return () => observer.disconnect();
  }, [position, view]);
  useLayoutEffect(() => position(view.current), [messages, position, view]);

  return <div className="cursor-chat-layer" ref={layer} role="group" aria-label={t('Messages des curseurs')} aria-live="polite" aria-relevant="additions">
    {messages.map(message => <button key={message.id} ref={node => {
      if (node) elements.current.set(message.id, node);
      else elements.current.delete(message.id);
    }} type="button" className="cursor-chat-bubble" style={{ borderInlineStartColor: message.color }} onClick={() => jump(message)}>
      <strong>{message.name}</strong><span>{message.text}</span>
    </button>)}
  </div>;
});

export function CursorChatComposer({ value, update, submit, close, restoreFocus }: {
  value: string;
  update: (text: string, transmit?: boolean) => void;
  submit: () => void;
  close: () => void;
  restoreFocus: () => void;
}) {
  const field = useRef<HTMLInputElement>(null);
  const composing = useRef(false);
  useLayoutEffect(() => {
    const input = field.current;
    input?.focus({ preventScroll: true });
    return () => { if (input && document.activeElement === input) restoreFocus(); };
  }, [restoreFocus]);
  return <form className="cursor-chat-composer" aria-label={t('Chat du curseur')} onSubmit={event => {
    event.preventDefault();
    if (!composing.current) submit();
  }}>
    <label>{t('Message temporaire')}<input ref={field} value={value} maxLength={160} autoComplete="off" spellCheck={false} aria-describedby="cursor-chat-usage"
      onCompositionStart={() => { composing.current = true; }} onCompositionEnd={event => { composing.current = false; update(event.currentTarget.value); }}
      onChange={event => update(event.currentTarget.value, !composing.current)}
      onKeyDown={event => {
        if (event.key === 'Escape' && !event.nativeEvent.isComposing) { event.preventDefault(); event.stopPropagation(); close(); }
      }}/></label>
    <button type="button" aria-label={t('Fermer le chat du curseur')} onClick={close}><span aria-hidden="true">×</span></button>
    <small id="cursor-chat-usage">{t('Visible pendant la frappe. Entrée libère le champ.')}</small>
  </form>;
}
