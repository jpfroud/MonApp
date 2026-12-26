import { useCallback, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import type { BoardObject } from './model';
import { currentPrototypeInteractions, prototypeFrames, prototypeInteractions, prototypeNavigationTarget, samePrototypeInteractions,
  type PrototypeNavigation, type PrototypeSceneInteraction } from './prototype-layout';
import './prototype-player.css';
import { t } from './i18n/text.ts';

type FrameArea = Pick<BoardObject, 'x' | 'y' | 'w' | 'h'>;
type RenderPage = (objects: BoardObject[], area: FrameArea) => Promise<{ image: Blob; width: number; height: number }>;
type SameRaster = (before: readonly BoardObject[], after: readonly BoardObject[], area: FrameArea) => boolean;
type Props = { objects: BoardObject[]; initialFrameId?: string; incarnations: ReadonlyMap<string, number>;
  renderPage: RenderPage; sameRaster: SameRaster; close: () => void; copyPending: boolean;
  onShare?: (frameId: string) => Promise<boolean> };
type ScreenVisit = { id: string; incarnation: number };
type Navigation = { id?: string; history: ScreenVisit[]; visit: number };
type RenderJob = { viewport: string; objects: BoardObject[]; frame: BoardObject; renderPage: RenderPage; interactions: PrototypeSceneInteraction[] };
type Preview = { viewport: string; url: string; width: number; height: number; interactions: PrototypeSceneInteraction[] };
type RenderQueue = { viewport: string | null; timer: number | null; requested: RenderJob | null;
  drawing: RenderJob | null; candidate: { image: Preview; source: RenderJob; decoding: boolean } | null; rendered: RenderJob | null; preview: Preview | null };
type ShareState = { key: string; status: 'copied' | 'failed' };

const historyLimit = 128;
const rasterLimit = 2048;
const bytesLimit = 20 * 1024 * 1024;
const renderDelay = 24;

function releasePreview(queue: RenderQueue) {
  if (!queue.preview) return;
  URL.revokeObjectURL(queue.preview.url);
  queue.preview = null;
}

function releaseCandidate(queue: RenderQueue) {
  if (!queue.candidate) return;
  URL.revokeObjectURL(queue.candidate.image.url);
  queue.candidate = null;
}

function scheduleRender(queue: RenderQueue, start: () => void) {
  if (queue.requested && !queue.drawing && !queue.candidate && queue.timer === null) {
    queue.timer = window.setTimeout(start, renderDelay);
  }
}

function validRaster(image: Blob, width: number, height: number) {
  return (image.type === 'image/jpeg' || image.type === 'image/png') && image.size > 0 && image.size <= bytesLimit
    && [width, height].every(size => Number.isInteger(size) && size > 0 && size <= rasterLimit);
}

function usePrototypePreview(job: RenderJob | null, sameRaster: SameRaster) {
  const queue = useRef<RenderQueue>({ viewport: null, timer: null, requested: null, drawing: null, candidate: null, rendered: null, preview: null });
  const [rasters, setRasters] = useState<{ preview: Preview | null; candidate: Preview | null }>({ preview: null, candidate: null });
  const [failed, setFailed] = useState<string | null>(null);

  const renderLatest = useCallback(async function renderLatest(): Promise<void> {
    const state = queue.current;
    state.timer = null;
    const source = state.requested;
    if (!source || state.drawing || state.candidate) return;
    state.requested = null;
    state.drawing = source;
    try {
      const { x, y, w, h } = source.frame;
      const { image, width, height } = await source.renderPage(source.objects, { x, y, w, h });
      if (state.viewport !== source.viewport) return;
      if (!validRaster(image, width, height)) throw new Error('Invalid prototype raster'); // hors traduction : erreur interne, jamais affichée
      const url = URL.createObjectURL(image);
      const candidate = { viewport: source.viewport, url, width, height, interactions: source.interactions };
      state.candidate = { image: candidate, source, decoding: false };
      setRasters({ preview: state.preview, candidate });
    } catch {
      if (state.viewport === source.viewport) setFailed(source.viewport);
    } finally {
      state.drawing = null;
      scheduleRender(state, () => void renderLatest());
    }
  }, []);

  useLayoutEffect(() => {
    const state = queue.current;
    const viewport = job?.viewport ?? null;
    if (state.viewport !== viewport) {
      releasePreview(state);
      releaseCandidate(state);
      state.rendered = null;
      state.requested = null;
      state.viewport = viewport;
      setRasters({ preview: null, candidate: null });
      setFailed(null);
    }
    if (!job) return;
    const reference = state.requested ?? state.drawing ?? state.candidate?.source ?? state.rendered;
    if (reference?.viewport === viewport && reference.renderPage === job.renderPage && samePrototypeInteractions(reference.interactions, job.interactions)
      && sameRaster(reference.objects, job.objects, job.frame)) return;
    state.requested = job;
    // Keep an already scheduled render: a continuous stream of edits must not reset its deadline.
    scheduleRender(state, () => void renderLatest());
  }, [job, renderLatest, sameRaster]);

  useLayoutEffect(() => {
    const state = queue.current;
    return () => {
      if (state.timer !== null) window.clearTimeout(state.timer);
      state.timer = null;
      state.viewport = null;
      state.requested = null;
      state.rendered = null;
      releasePreview(state);
      releaseCandidate(state);
    };
  }, []);

  function settleCandidate(candidate: Preview, decoded: boolean) {
    const state = queue.current;
    if (state.candidate?.image !== candidate || state.viewport !== candidate.viewport) return;
    if (decoded) {
      releasePreview(state);
      state.preview = candidate;
      state.rendered = state.candidate.source;
      state.candidate = null;
      setFailed(null);
    } else {
      releaseCandidate(state);
      setFailed(candidate.viewport);
    }
    setRasters({ preview: state.preview, candidate: null });
    scheduleRender(state, () => void renderLatest());
  }

  return {
    preview: rasters.preview?.viewport === job?.viewport ? rasters.preview : null,
    candidate: rasters.candidate?.viewport === job?.viewport ? rasters.candidate : null,
    prepare(candidate: Preview, image: HTMLImageElement) {
      const pending = queue.current.candidate;
      if (pending?.image !== candidate || pending.decoding) return;
      pending.decoding = true;
      void image.decode().then(() => settleCandidate(candidate, true), () => settleCandidate(candidate, false));
    },
    discard: (candidate: Preview) => settleCandidate(candidate, false),
    failed: !!job && failed === job.viewport,
    clearError: () => setFailed(null),
  };
}

function frameLabel(frame: BoardObject, index: number) {
  return frame.text?.trim().replace(/\s+/gu, ' ').slice(0, 140) || t('Zone {number}', { number: index + 1 });
}

export default function PrototypePlayer({ objects, initialFrameId, incarnations, renderPage, sameRaster, close,
  copyPending, onShare }: Props) {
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
  const viewport = frame ? `${renderKey}:${incarnations.get(frame.id) ?? 0}:${frame.x}:${frame.y}:${frame.w}:${frame.h}` : null;
  const projected = useMemo(() => frame ? prototypeInteractions(objects, frame.id, incarnations).map(item =>
    ({ ...item, incarnation: incarnations.get(item.id) ?? 0 })) : [],
  [objects, frame?.id, incarnations]);
  const job = useMemo(() => frame && viewport ? { viewport, objects, frame, renderPage, interactions: projected } : null,
    [objects, frame, viewport, renderPage, projected]);
  const { preview, candidate, prepare, discard, failed, clearError } = usePrototypePreview(job, sameRaster);
  const raster = preview ?? candidate;
  const interactions = useMemo(() => preview ? currentPrototypeInteractions(preview.interactions, projected) : [], [preview, projected]);
  const previous = useMemo(() => navigation.history.filter(({ id, incarnation }) =>
    screens.has(id) && (incarnations.get(id) ?? 0) === incarnation), [navigation.history, screens, incarnations]);
  const next = selected && frames[selected.index + 1];
  const selectorId = useId();
  const screenName = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const focusScreen = useRef(false);
  const shareStatus = shareState?.key === renderKey ? shareState.status : null;

  useLayoutEffect(() => {
    const title = heading.current;
    const dialog = title?.closest('dialog');
    const active = document.activeElement;
    const lostDialogFocus = dialog?.open && (active === dialog || !dialog.contains(active));
    if (focusScreen.current || lostDialogFocus) title?.focus({ preventScroll: true });
    focusScreen.current = false;
  }, [interactions, renderKey]);

  useLayoutEffect(() => {
    if (navigation.id && !screens.has(navigation.id)) {
      setNavigation(current => ({ ...current, id: start?.id, history: previous }));
    }
  }, [navigation.id, previous, screens, start?.id]);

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
    const visit = { id: frame.id, incarnation: incarnations.get(frame.id) ?? 0 };
    setNavigation(current => ({ id, visit: current.visit + 1, history: [...previous, visit].slice(-historyLimit) }));
  }

  function destination(item: PrototypeNavigation) {
    const id = prototypeNavigationTarget(item, checked, incarnations);
    return id && screens.has(id) ? id : null;
  }

  function follow(item: PrototypeNavigation) {
    const id = destination(item);
    if (id) open(id, true);
  }

  function goBack() {
    const former = previous.at(-1);
    if (!former) return;
    focusScreen.current = true;
    setNavigation(current => ({ id: former.id, visit: current.visit + 1, history: previous.slice(0, -1) }));
  }

  function restart() {
    if (!start) return;
    setChecked(current => current.size ? new Map() : current);
    if (start.id === frame?.id && !navigation.history.length) return;
    focusScreen.current = true;
    setNavigation(current => ({ id: start.id, history: [], visit: current.visit + 1 }));
  }

  function checkboxInput({ id, label, incarnation = 0 }: Extract<PrototypeSceneInteraction, { kind: 'checkbox' }>) {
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
    if (!onShare || !frame || !renderKey || copyPending) return;
    setShareState(null);
    try {
      if (await onShare(frame.id)) setShareState({ key: renderKey, status: 'copied' });
    } catch {
      setShareState({ key: renderKey, status: 'failed' });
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

  if (!selected) return <p className="dialog-subtitle">{t('Créez une zone pour définir le premier écran du prototype.')}</p>;

  return <section className="prototype-player" aria-label={t('Lecteur du prototype')} onKeyDown={keyboard}>
    <div className="prototype-player__bar">
      <div className="prototype-player__picker">
        <label htmlFor={selectorId}>{t('Écran du prototype')}</label>
        <select id={selectorId} value={selected.frame.id} onChange={event => open(event.currentTarget.value, false)}>
          {frames.map((frame, index) => <option key={frame.id} value={frame.id}>{frameLabel(frame, index)}</option>)}
        </select>
      </div>
      <div className="prototype-player__actions">
        <button type="button" className="button button-secondary" onClick={goBack} disabled={!previous.length}>{t('Écran précédent')}</button>
        <button type="button" className="button button-secondary" onClick={restart}
          disabled={!previous.length && start?.id === selected.frame.id && !checked.size}>{t('Recommencer le prototype')}</button>
        <button type="button" className="button button-primary" disabled={!next} onClick={() => next && open(next.id, true)}>{t('Écran suivant')}</button>
        {onShare && <button type="button" className="button button-secondary" disabled={copyPending} onClick={() => void share()}>{t('Copier le lien de cet écran')}</button>}
      </div>
    </div>
    {shareStatus === 'copied' && <p className="prototype-player__status" role="status">{t('Lien copié.')}</p>}
    {shareStatus === 'failed' && <p className="form-error" role="alert">{t('Le lien n’a pas pu être copié.')}</p>}

    <section className="prototype-player__view" aria-labelledby={screenName}>
      <h3 id={screenName} ref={heading} tabIndex={-1}>{selected.name}</h3>
      <div className="prototype-player__tray">
        {raster && <div className="prototype-player__screen" style={{ '--prototype-ratio': raster.width / raster.height } as CSSProperties}>
          {[preview, candidate].map(image => image && <img key={image.url} src={image.url}
            className={image === candidate ? 'prototype-player__image-pending' : undefined}
            aria-hidden={image === candidate || undefined} alt={image === candidate ? '' : t('Aperçu de l’écran {name}', { name: selected.name })}
            width={image.width} height={image.height} draggable={false}
            onLoad={image === candidate ? event => prepare(image, event.currentTarget) : undefined}
            onError={image === candidate ? () => discard(image) : undefined}/>)}
          {interactions.map(item => {
            const style = { left: `${item.left}%`, top: `${item.top}%`, width: `${item.width}%`, height: `${item.height}%` };
            return item.kind !== 'checkbox'
              ? <button key={item.id} type="button" className="prototype-player__hotspot" aria-label={item.label} title={item.label}
                style={style} disabled={!destination(item)} onClick={() => follow(item)}/>
              : <label key={item.id} className="prototype-player__hotspot prototype-player__checkbox" style={style}>
                {checkboxInput(item)}<span className="prototype-player__checkmark" aria-hidden="true"/>
              </label>;
          })}
        </div>}
        {!preview && !failed && <p className="prototype-player__loading" role="status">{t('Chargement de l’écran…')}</p>}
        {failed && <div className="prototype-player__failure">
          <p role="alert">{t('L’aperçu de cet écran est indisponible.')}</p>
          <button type="button" className="button button-secondary" onClick={() => { clearError(); setAttempt(value => value + 1); }}>{t('Réessayer le rendu')}</button>
        </div>}
      </div>
      {!!interactions.length && <details className="prototype-player__links" key={selected.frame.id}>
        <summary>{interactions.some(item => item.kind === 'checkbox') ? t('Interactions de cet écran') : t('Liens de cet écran')}</summary>
        <ul>{interactions.map(item => <li key={item.id}>
          {item.kind !== 'checkbox'
            ? <button type="button" className="button button-secondary" disabled={!destination(item)} onClick={() => follow(item)}>{item.label}</button>
            : <label className="prototype-player__checkbox-fallback">{checkboxInput(item)}<span>{item.label}</span></label>}
        </li>)}</ul>
      </details>}
    </section>
  </section>;
}
