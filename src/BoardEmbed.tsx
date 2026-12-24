import { useEffect, useMemo, useState } from 'react';
import Canvas from './Canvas';
import { keepIconImages } from './icon-library/placed-icons';
import type { BoardBackground } from './board-background';
import { readTagColors, type BoardTag } from './board-tags';
import { defaultBrushPresets } from './brush-settings';
import type { BoardObject, CameraCommand, Presence } from './model';
import { frameBox } from '../server/frame-appearance.mjs';
import { useLiveBoardEmbed } from './useLiveBoardEmbed';
import './board-embed.css';
import { languageHeader, t } from './i18n/text.ts';
import { readHiddenSteps } from './outline/step-label';

keepIconImages();

export interface PublishedBoard {
  title: string;
  objects: BoardObject[];
  frameIds: string[];
  frameId?: string;
  background?: BoardBackground;
  tagColors?: BoardTag[];
  expiresAt: string;
}

export type BoardEmbedState = { phase: 'checking' | 'unavailable' | 'retry' } | { phase: 'ready'; board: PublishedBoard };
const idle = () => {};
const selection: string[] = [];
const peers: Presence[] = [];
const refreshInterval = 8000;

export default function BoardEmbed({ id, token, live }: { id: string; token: string; live: boolean }) {
  const [frozenState, setState] = useState<BoardEmbedState>({ phase: 'checking' });
  const [attempt, setAttempt] = useState(0);
  const liveState = useLiveBoardEmbed(live ? id : undefined, token, attempt);
  const state = live ? liveState : frozenState;
  const [navigation, setNavigation] = useState<{ index: number | null; token: number }>({ index: 0, token: 0 });
  const board = state.phase === 'ready' ? state.board : undefined;
  const tagColors = useMemo(() => readTagColors(board?.tagColors), [board]);

  useEffect(() => {
    if (live) return;
    const controller = new AbortController();
    const path = `/api/embeds/${encodeURIComponent(id)}`;
    let loaded = false;
    let checking = false;
    let unavailable = false;
    let connection = 0;
    let timer: number | undefined;

    function clearExpiry() {
      if (timer !== undefined) window.clearTimeout(timer);
      timer = undefined;
    }

    function close() {
      clearExpiry();
      unavailable = true;
      setState({ phase: 'unavailable' });
    }

    async function read() {
      if (checking || unavailable || controller.signal.aborted || (document.hidden && loaded)) return;
      const observed = connection;
      checking = true;
      try {
        const response = await fetch(path, {
          method: loaded ? 'HEAD' : 'GET', credentials: 'omit', cache: 'no-store', redirect: 'error',
          headers: { ...languageHeader(), Authorization: `Bearer ${token}` }, signal: AbortSignal.any([controller.signal, AbortSignal.timeout(5000)]),
        });
        if (controller.signal.aborted || observed !== connection) return;
        if (response.status === 401 || response.status === 403 || response.status === 404 || response.status === 410) {
          close();
          return;
        }
        if (!response.ok) throw new Error(t('Publication momentanément indisponible.'));
        if (loaded) return;
        const snapshot: PublishedBoard = await response.json();
        if (controller.signal.aborted || observed !== connection) return;
        const expiry = Date.parse(snapshot.expiresAt);
        if (typeof snapshot.title !== 'string' || !Array.isArray(snapshot.objects) || !Array.isArray(snapshot.frameIds) || !Number.isFinite(expiry)) {
          throw new Error(t('La publication est illisible.'));
        }
        if (expiry <= Date.now()) { close(); return; }
        loaded = true;
        clearExpiry();
        timer = window.setTimeout(close, Math.min(2_147_483_647, expiry - Date.now()));
        setState({ phase: 'ready', board: { ...snapshot, objects: readHiddenSteps(snapshot.objects) } });
      } catch {
        if (!controller.signal.aborted && observed === connection) { loaded = false; clearExpiry(); setState({ phase: 'retry' }); }
      } finally { checking = false; }
    }

    const refresh = () => void read();
    const offline = () => {
      if (unavailable || controller.signal.aborted) return;
      connection++;
      loaded = false;
      clearExpiry();
      setState({ phase: 'retry' });
    };
    refresh();
    const interval = window.setInterval(refresh, refreshInterval);
    window.addEventListener('focus', refresh);
    window.addEventListener('online', refresh);
    window.addEventListener('offline', offline);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      controller.abort();
      window.clearInterval(interval);
      clearExpiry();
      window.removeEventListener('focus', refresh);
      window.removeEventListener('online', refresh);
      window.removeEventListener('offline', offline);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [attempt, id, live, token]);

  const frames = useMemo(() => {
    if (!board) return [];
    const byId = new Map(board.objects.filter(object => object.type === 'frame').map(frame => [frame.id, frame]));
    return board.frameIds.flatMap(id => {
      const frame = byId.get(id);
      return frame ? [frame] : [];
    });
  }, [board]);
  const frame = board?.frameId ? frames[0] : navigation.index === null ? undefined : frames[navigation.index];
  const camera = useMemo<CameraCommand>(() => frame ? { action: 'focus', bounds: frameBox(frame), token: navigation.token }
    : { action: 'fit', token: navigation.token }, [frame, navigation.token]);

  function go(index: number | null) {
    setNavigation(previous => ({ index, token: previous.token + 1 }));
  }

  if (!board) return <main className="loading-page">
    {state.phase === 'checking' ? <p role="status">{t('Ouverture de la publication…')}</p>
      : state.phase === 'unavailable' ? <p role="alert">{t('Cette publication n’est plus accessible.')}</p>
        : <><p role="alert">{t('La publication est momentanément indisponible.')}</p>
          <button type="button" className="button button-secondary" onClick={() => { setState({ phase: 'checking' }); setAttempt(value => value + 1); }}>{t('Réessayer')}</button></>}
  </main>;

  return <div className="embedded-board">
    <header>
      <div className="embed-heading"><h1>{board.title}</h1><span>{live ? t('En direct · Lecture seule') : t('Lecture seule')}</span></div>
      {!board.frameId && <nav aria-label={t('Navigation de la publication')}>
        {frames.length > 0 && <>
          <button type="button" className="button button-secondary" aria-label={t('Zone précédente')} disabled={navigation.index === null || navigation.index < 1}
            onClick={() => go((navigation.index ?? 0) - 1)}>←</button>
          {frame && <span aria-live="polite" className="embed-frame-position">{(navigation.index ?? 0) + 1} / {frames.length}</span>}
          <button type="button" className="button button-secondary" aria-label={t('Zone suivante')} disabled={navigation.index !== null && navigation.index >= frames.length - 1}
            onClick={() => go((navigation.index ?? -1) + 1)}>→</button>
        </>}
        <button type="button" className="button button-secondary" onClick={() => go(null)}>{t('Vue d’ensemble')}</button>
      </nav>}
    </header>
    <main aria-label={frame?.text?.trim() || t('Canevas de la publication')}>
      <Canvas objects={board.objects} background={board.background} tagColors={tagColors} selectedIds={selection} peers={peers} canEdit={false}
        tool="hand" brushPresets={defaultBrushPresets} cameraCommand={camera} showCursors={false}
        onSelection={idle} onToolChange={idle} onOperation={idle} onPresence={idle}/>
    </main>
  </div>;
}
