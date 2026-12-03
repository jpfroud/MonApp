import { useCallback, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import type { BoardObject } from './model';
import { prototypeFrames, prototypeInteractions, type PrototypeInteraction } from './prototype-layout';
import './prototype-player.css';

type FrameArea = Pick<BoardObject, 'x' | 'y' | 'w' | 'h'>;
type RenderPage = (objects: BoardObject[], area: FrameArea) => Promise<{ image: Blob; width: number; height: number }>;
type Props = { objects: BoardObject[]; initialFrameId?: string; incarnations: ReadonlyMap<string, number>;
  renderPage: RenderPage; close: () => void; onShare?: (frameId: string) => Promise<void> };
type Navigation = { id?: string; history: string[]; visit: number };
type RenderJob = { id: symbol; objects: BoardObject[]; frame: BoardObject; renderPage: RenderPage };
type Preview = { jobId: symbol; url: string; width: number; height: number; interactions: PrototypeInteraction[] };
type RenderQueue = { active: symbol | null; requested: RenderJob | null; running: boolean; preview: Preview | null };
type ShareState = { key: string; status: 'pending' | 'copied' | 'failed' };

const historyLimit = 128;
const rasterLimit = 2048;
const bytesLimit = 20 * 1024 * 1024;

function releasePreview(queue: RenderQueue) {
  if (!queue.preview) return;
  URL.revokeObjectURL(queue.preview.url);
  queue.preview = null;
}

function validRaster(image: Blob, width: number, height: number) {
  return (image.type === 'image/jpeg' || image.type === 'image/png') && image.size > 0 && image.size <= bytesLimit
    && [width, height].every(size => Number.isInteger(size) && size > 0 && size <= rasterLimit);
}

function usePrototypePreview(job: RenderJob | null) {
  const queue = useRef<RenderQueue>({ active: null, requested: null, running: false, preview: null });
  const [preview, setPreview] = useState<Preview | null>(null);
  const [failed, setFailed] = useState<symbol | null>(null);

  const renderLatest = useCallback(async () => {
    const state = queue.current;
    if (state.running) return;
    state.running = true;
    try {
      while (state.requested) {
        const source = state.requested;
        state.requested = null;
        try {
          const { x, y, w, h } = source.frame;
          const { image, width, height } = await source.renderPage(source.objects, { x, y, w, h });
          if (state.active !== source.id) continue;
          if (!validRaster(image, width, height)) throw new Error('Invalid prototype raster');
          const interactions = prototypeInteractions(source.objects, source.frame.id);
          const url = URL.createObjectURL(image);
          releasePreview(state);
          state.preview = { jobId: source.id, url, width, height, interactions };
          setPreview(state.preview);
          setFailed(null);
        } catch {
          if (state.active === source.id) setFailed(source.id);
        }
      }
    } finally { state.running = false; }
  }, []);

  useLayoutEffect(() => {
    const state = queue.current;
    if (state.preview?.jobId !== job?.id) releasePreview(state);
    state.active = job?.id ?? null;
    state.requested = job;
    const timer = job && window.setTimeout(() => void renderLatest(), 24);
    return () => {
      if (timer !== null) window.clearTimeout(timer);
      state.active = null;
      state.requested = null;
    };
  }, [job, renderLatest]);

  useLayoutEffect(() => {
    const state = queue.current;
    return () => releasePreview(state);
  }, []);

  return { preview: preview?.jobId === job?.id ? preview : null, failed: !!job && failed === job.id, clearError: () => setFailed(null) };
}

function frameLabel(frame: BoardObject, index: number) {
  return frame.text?.trim().replace(/\s+/gu, ' ').slice(0, 140) || `Cadre ${index + 1}`;
}

export default function PrototypePlayer({ objects, initialFrameId, incarnations, renderPage, close, onShare }: Props) {
  const frames = useMemo(() => prototypeFrames(objects), [objects]);
  const screens = useMemo(() => new Map(frames.map((frame, index) => [frame.id, { frame, index, name: frameLabel(frame, index) }])), [frames]);
  const start = (initialFrameId ? screens.get(initialFrameId)?.frame : undefined) ?? frames[0];
  const [navigation, setNavigation] = useState<Navigation>({ id: initialFrameId, history: [], visit: 0 });
  const [checked, setChecked] = useState<ReadonlyMap<string, number>>(() => new Map());
  const [attempt, setAttempt] = useState(0);
  const [shareState, setShareState] = useState<ShareState | null>(null);
  const selected = (navigation.id ? screens.get(navigation.id) : undefined) ?? (start && screens.get(start.id));
  const frame = selected?.frame;
  const renderKey = frame ? `${navigation.visit}:${attempt}:${frame.id}` : null;
  // The navigation key can stay the same while the scene changes.
  const job = useMemo(() => frame && renderKey ? { id: Symbol(), objects, frame, renderPage } : null,
    [objects, frame, renderKey, renderPage, incarnations]);
  const { preview, failed, clearError } = usePrototypePreview(job);
  const previous = navigation.history.filter(id => screens.has(id));
  const next = selected && frames[selected.index + 1];
  const selectorId = useId();
  const screenName = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const focusScreen = useRef(false);
  const shareInFlight = useRef<symbol | null>(null);
  const shareStatus = shareState?.key === renderKey ? shareState.status : null;

  useLayoutEffect(() => {
    if (focusScreen.current && heading.current) heading.current.focus({ preventScroll: true });
    focusScreen.current = false;
    return () => { shareInFlight.current = null; };
  }, [renderKey]);

  useLayoutEffect(() => {
    if (navigation.id && !screens.has(navigation.id)) {
      setNavigation(current => ({ ...current, id: start?.id, history: current.history.filter(id => screens.has(id)) }));
    }
  }, [navigation.id, screens, start?.id]);

  useLayoutEffect(() => {
    setChecked(current => {
      if (!current.size) return current;
      const ids = new Set(objects.filter(object => object.prototypeControl === 'checkbox').map(object => object.id));
      const next = new Map(current);
      for (const [id, incarnation] of current) {
        if (!ids.has(id) || incarnation !== (incarnations.get(id) ?? 0)) next.delete(id);
      }
      return next.size === current.size ? current : next;
    });
  }, [objects, incarnations]);

  function open(id: string, focus: boolean) {
    if (!frame || frame.id === id || !screens.has(id)) return;
    focusScreen.current = focus;
    setNavigation(current => ({ id, visit: current.visit + 1, history: [...previous, frame.id].slice(-historyLimit) }));
  }

  function goBack() {
    const former = previous.at(-1);
    if (!former) return;
    focusScreen.current = true;
    setNavigation(current => ({ id: former, visit: current.visit + 1, history: previous.slice(0, -1) }));
  }

  function restart() {
    if (!start) return;
    setChecked(current => current.size ? new Map() : current);
    if (start.id === frame?.id && !previous.length) return;
    focusScreen.current = true;
    setNavigation(current => ({ id: start.id, history: [], visit: current.visit + 1 }));
  }

  function checkboxInput({ id, label }: Extract<PrototypeInteraction, { kind: 'checkbox' }>) {
    const incarnation = incarnations.get(id) ?? 0;
    return <input type="checkbox" aria-label={label} checked={checked.get(id) === incarnation} onChange={event => {
      const value = event.currentTarget.checked;
      setChecked(current => {
        const next = new Map(current);
        if (value) next.set(id, incarnation);
        else next.delete(id);
        return next;
      });
    }}/>;
  }

  async function share() {
    if (!onShare || !frame || !renderKey || shareInFlight.current) return;
    const request = Symbol();
    shareInFlight.current = request;
    setShareState({ key: renderKey, status: 'pending' });
    try {
      await onShare(frame.id);
      if (shareInFlight.current === request) setShareState({ key: renderKey, status: 'copied' });
    } catch {
      if (shareInFlight.current === request) setShareState({ key: renderKey, status: 'failed' });
    } finally {
      if (shareInFlight.current === request) shareInFlight.current = null;
    }
  }

  function keyboard(event: KeyboardEvent<HTMLElement>) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.nativeEvent.isComposing || event.defaultPrevented) return;
    if (event.target instanceof Element && event.target.closest('select, input, textarea, [contenteditable="true"]')) return;
    if (event.key === 'Escape') close();
    else if (event.key === 'ArrowLeft' && previous.length) goBack();
    else if (event.key === 'ArrowRight' && next) open(next.id, true);
    else return;
    event.preventDefault();
    event.stopPropagation();
  }

  if (!selected) return <p className="dialog-subtitle">Créez un cadre pour définir le premier écran du prototype.</p>;
  const interactions = preview?.interactions.filter(item => item.kind === 'checkbox' || screens.has(item.targetId)) ?? [];

  return <section className="prototype-player" aria-label="Lecteur du prototype" onKeyDown={keyboard}>
    <div className="prototype-player__bar">
      <div className="prototype-player__picker">
        <label htmlFor={selectorId}>Écran du prototype</label>
        <select id={selectorId} value={selected.frame.id} onChange={event => open(event.currentTarget.value, false)}>
          {frames.map((frame, index) => <option key={frame.id} value={frame.id}>{frameLabel(frame, index)}</option>)}
        </select>
      </div>
      <div className="prototype-player__actions">
        <button type="button" className="button button-secondary" onClick={goBack} disabled={!previous.length}>Écran précédent</button>
        <button type="button" className="button button-secondary" onClick={restart}
          disabled={!previous.length && start?.id === selected.frame.id && !checked.size}>Recommencer le prototype</button>
        <button type="button" className="button button-primary" disabled={!next} onClick={() => next && open(next.id, true)}>Écran suivant</button>
        {onShare && <button type="button" className="button button-secondary" disabled={shareStatus === 'pending'} onClick={() => void share()}>Copier le lien de cet écran</button>}
      </div>
    </div>
    {shareStatus === 'copied' && <p className="prototype-player__status" role="status">Lien copié.</p>}
    {shareStatus === 'failed' && <p className="form-error" role="alert">Le lien n’a pas pu être copié.</p>}

    <section className="prototype-player__view" aria-labelledby={screenName}>
      <h3 id={screenName} ref={heading} tabIndex={-1}>{selected.name}</h3>
      <div className="prototype-player__tray">
        {preview ? <div className="prototype-player__screen" style={{ '--prototype-ratio': preview.width / preview.height } as CSSProperties}>
          <img src={preview.url} alt={`Aperçu de l’écran ${selected.name}`} width={preview.width} height={preview.height} draggable={false}/>
          {interactions.map(item => {
            const style = { left: `${item.left}%`, top: `${item.top}%`, width: `${item.width}%`, height: `${item.height}%` };
            return item.kind === 'link'
              ? <button key={item.id} type="button" className="prototype-player__hotspot" aria-label={item.label} title={item.label}
                style={style} onClick={() => open(item.targetId, true)}/>
              : <label key={item.id} className="prototype-player__hotspot prototype-player__checkbox" style={style}>
                {checkboxInput(item)}<span className="prototype-player__checkmark" aria-hidden="true"/>
              </label>;
          })}
        </div> : !failed && <p className="prototype-player__loading" role="status">Chargement de l’écran…</p>}
        {failed && <div className="prototype-player__failure">
          <p role="alert">L’aperçu de cet écran est indisponible.</p>
          <button type="button" className="button button-secondary" onClick={() => { clearError(); setAttempt(value => value + 1); }}>Réessayer le rendu</button>
        </div>}
      </div>
      {!!interactions.length && <details className="prototype-player__links" key={selected.frame.id}>
        <summary>{interactions.some(item => item.kind === 'checkbox') ? 'Interactions de cet écran' : 'Liens de cet écran'}</summary>
        <ul>{interactions.map(item => <li key={item.id}>
          {item.kind === 'link'
            ? <button type="button" className="button button-secondary" onClick={() => open(item.targetId, true)}>{item.label}</button>
            : <label className="prototype-player__checkbox-fallback">{checkboxInput(item)}<span>{item.label}</span></label>}
        </li>)}</ul>
      </details>}
    </section>
  </section>;
}
