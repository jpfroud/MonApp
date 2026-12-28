import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { BoardCellTextFormat, BoardLabelTextFormat } from '../server/board-rich-text.mjs';
import { frameBox } from '../server/frame-appearance.mjs';
import type { TableFieldArchive } from '../server/table-field-data.mjs';
import { isBoardBackground, type BoardBackground } from './board-background';
import { defaultBrushPresets } from './brush-settings';
import type { TagColors } from './board-tags';
import type BoardCanvas from './Canvas';
import type { ApiRequest, BoardObject, BoardVersion, CameraCommand, Presence } from './model';
import { fieldKindLabels, parseTableText } from './table';
import { formatTimelineDate, parseCalendarDay } from './timeline';
import { timelineMilestoneColorLabels, type TimelineMilestone } from './timeline-milestone';
import { replayLink } from './version-replay-link';
import { versionFormatHeaders, withCheckedFormats } from './versions/read-version';
import TableEditor from './TableEditor';
import VersionEmbedControls from './VersionEmbedControls';
import VersionComparison, { type VersionComparisonAccess } from './VersionComparison';
import './version-preview-playback.css';
import { locale, plural, t } from './i18n/text.ts';
import { rich } from './i18n/rich';

type Preview = { version: BoardVersion; objects: BoardObject[]; presentation?: { frameIds: string[]; background: BoardBackground }; background?: BoardBackground;
  timelineMilestones?: TimelineMilestone[]; tableFields?: TableFieldArchive;
  textFormats?: { objectId: string; format: BoardLabelTextFormat }[]; shapeLabels?: true;
  tableTextFormats?: { objectId: string; format: BoardCellTextFormat }[]; textBackgrounds?: { objectId: string; color: string }[] };
type Replay = { id: string; versionId: string; name: string; createdAt: string; frameCount: number };
type SharedPreview = Preview & { replay: Replay };
type Playback = { index: number; playing: boolean };
const idle = () => {};
const peers: Presence[] = [];
const slideDurationMs = 5_000;
const replayCheckMs = 8_000;
const replayUnavailable = t('Cette relecture partagée n’est plus accessible.');

function accessLost(error: unknown) {
  return error !== null && typeof error === 'object' && 'status' in error &&
    (error.status === 401 || error.status === 403 || error.status === 404);
}

function frozenFrames(preview: Preview | null): BoardObject[] {
  if (preview?.version.kind === 'automatic' || !Array.isArray(preview?.presentation?.frameIds)) return [];
  const frames = new Map(preview.objects.filter(object => object.type === 'frame').map(frame => [frame.id, frame]));
  const ordered = [];
  for (const id of preview.presentation.frameIds) {
    const frame = frames.get(id);
    if (!frame) continue;
    ordered.push(frame);
    frames.delete(id);
  }
  return ordered;
}

interface PreviewIdentity {
  boardId: string;
  accountId: string;
  request: ApiRequest;
}

interface ShareProps extends PreviewIdentity { versionId: string }

function ReplaySharingOpen({ boardId, accountId, versionId, request }: ShareProps) {
  const [replay, setReplay] = useState<Replay | null>();
  const [busy, setBusy] = useState(false);
  const [confirmation, setConfirmation] = useState<'create' | 'remove' | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const lifetime = useRef<AbortController | null>(null);
  const pending = useRef(false);
  const linkInput = useRef<HTMLInputElement>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const actionButton = useRef<HTMLButtonElement>(null);
  const path = `/boards/${encodeURIComponent(boardId)}/replays`;

  const perform = useCallback(async (action: 'list' | 'create' | 'remove', replayId?: string) => {
    const controller = lifetime.current;
    if (!controller || controller.signal.aborted || pending.current) return;
    pending.current = true;
    setBusy(true);
    setError('');
    if (action !== 'list') setNotice('');
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(8_000)]);
    const headers = { 'X-Canevif-Account': accountId };
    try {
      switch (action) {
        case 'list': {
          const { replays } = await request<{ replays: Replay[] }>(path, 'GET', undefined, signal, headers);
          if (!controller.signal.aborted) setReplay(replays.find(item => item.versionId === versionId) ?? null);
          break;
        }
        case 'create': {
          const result = await request<{ replay: Replay; created: boolean }>(path, 'POST', { versionId }, signal, headers);
          if (!controller.signal.aborted) {
            if (result.replay?.versionId !== versionId || typeof result.replay.id !== 'string') throw new Error(t('Le partage est indisponible.'));
            setReplay(result.replay);
            setNotice(result.created ? t('Lien de relecture créé.') : t('Le lien de relecture est déjà disponible.'));
            requestAnimationFrame(() => { if (!controller.signal.aborted) linkInput.current?.focus(); });
          }
          break;
        }
        case 'remove': {
          if (!replayId) return;
          const result = await request<{ ok: boolean }>(`${path}/${encodeURIComponent(replayId)}`, 'DELETE', undefined, signal, headers);
          if (!controller.signal.aborted) {
            if (result.ok !== true) throw new Error(t('Le retrait du lien n’a pas pu être confirmé.'));
            setReplay(null);
            setNotice(t('Lien de relecture retiré.'));
            requestAnimationFrame(() => { if (!controller.signal.aborted) actionButton.current?.focus(); });
          }
          break;
        }
      }
    } catch (failure) {
      if (!controller.signal.aborted) {
        setReplay(undefined);
        setError(failure instanceof Error ? failure.message : t('Le partage est momentanément indisponible.'));
      }
    } finally {
      if (!controller.signal.aborted) {
        pending.current = false;
        setBusy(false);
      }
    }
  }, [accountId, path, request, versionId]);

  useEffect(() => {
    const controller = new AbortController();
    lifetime.current = controller;
    pending.current = false;
    void perform('list');
    function refresh() { if (!document.hidden) void perform('list'); }
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      controller.abort();
      lifetime.current = null;
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [perform]);

  useEffect(() => { if (confirmation) cancelButton.current?.focus(); }, [confirmation]);

  const url = replay ? replayLink(boardId, replay.id).href : null;

  async function copy() {
    const controller = lifetime.current;
    if (!url || !controller || pending.current) return;
    try {
      await navigator.clipboard.writeText(url);
      if (!controller.signal.aborted) setNotice(t('Lien de relecture copié.'));
    } catch {
      if (controller.signal.aborted) return;
      linkInput.current?.focus();
      linkInput.current?.select();
      setNotice(t('Copiez le texte sélectionné.'));
    }
  }

  return <div className="version-replay-share-body">
    {error && <p className="form-error" role="alert">{error}</p>}
    {notice && <p className="field-hint" role="status">{notice}</p>}
    {replay === undefined && (busy ? <p className="field-hint" role="status">{t('Chargement du lien de relecture…')}</p> :
      <button className="text-button" type="button" onClick={() => void perform('list')}>{t('Actualiser les liens de relecture')}</button>)}
    {replay === null && !confirmation && <button ref={actionButton} className="button button-secondary" type="button" disabled={busy}
      onClick={() => setConfirmation('create')}>{t('Créer un lien de relecture')}</button>}
    {replay && url && !confirmation && <>
      <div className="version-replay-share-link">
        <label>{t('Lien de relecture')}<input ref={linkInput} readOnly value={url} onFocus={event => event.currentTarget.select()}/></label>
        <button className="button button-secondary" type="button" disabled={busy} onClick={() => void copy()}>{t('Copier le lien de relecture')}</button>
      </div>
      <button ref={actionButton} className="button button-danger" type="button" disabled={busy} onClick={() => setConfirmation('remove')}>
        {t('Retirer le lien de relecture')}
      </button>
    </>}
    {confirmation && <div className="version-replay-confirm" role="group" aria-label={confirmation === 'create' ? t('Confirmer le partage de la relecture') : t('Confirmer le retrait du lien')}>
      <p>{confirmation === 'create' ? t('Les membres du tableau pourront voir tous les objets historiques de cette version, y compris ceux des étapes masquées du plan.')
        : t('Le retrait ferme l’accès à cette relecture partagée.')}</p>
      <div className="button-row">
        <button ref={cancelButton} className="button button-secondary" type="button" disabled={busy} onClick={() => {
          setConfirmation(null);
          requestAnimationFrame(() => actionButton.current?.focus());
        }}>{t('Annuler')}</button>
        <button className={confirmation === 'create' ? 'button button-primary' : 'button button-danger'} type="button"
          disabled={busy || (confirmation === 'remove' && !replay)} onClick={() => {
            const action = confirmation;
            setConfirmation(null);
            void perform(action, replay?.id);
          }}>{confirmation === 'create' ? t('Confirmer le partage') : t('Confirmer le retrait')}</button>
      </div>
    </div>}
  </div>;
}

function ReplaySharing(props: ShareProps) {
  const [open, setOpen] = useState(false);
  return <details className="version-replay-sharing" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>{t('Partager la relecture')}</summary>
    {open && <ReplaySharingOpen {...props}/>}
  </details>;
}

interface CommonProps extends PreviewIdentity {
  Canvas: typeof BoardCanvas;
  describe: (object: BoardObject) => string;
  versionEmbeds?: boolean;
  /** Couleurs actuelles des étiquettes : une version ne garde que leurs noms. */
  tagColors?: TagColors;
}

type Props = CommonProps & ({ versionId: string; onRestore: () => void; comparison: VersionComparisonAccess; replayId?: never }
  | { replayId: string; versionId?: never; onRestore?: never; comparison?: never });

function PreviewContent({ Canvas, boardId, accountId, versionId, replayId, request, describe, onRestore, versionEmbeds, comparison, tagColors }: Props) {
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState('');
  const [checkError, setCheckError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [camera, setCamera] = useState<CameraCommand>();
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [playback, setPlayback] = useState<Playback | null>(null);
  const controls = useRef<HTMLDivElement>(null);
  const advanceTimer = useRef<number | undefined>(undefined);
  const frames = useMemo(() => frozenFrames(preview), [preview]);
  const activeFrame = playback ? frames[playback.index] : undefined;
  const shared = replayId !== undefined;
  const richTextFormats = useMemo(() => shared || !preview?.textFormats ? undefined
    : new Map(preview.textFormats.map(({ objectId, format }) => [objectId, format])), [preview, shared]);
  const textBackgrounds = useMemo(() => shared || !preview?.textBackgrounds ? undefined
    : new Map(preview.textBackgrounds.map(({ objectId, color }) => [objectId, color])), [preview, shared]);
  const tableTextFormats = useMemo(() => shared || !preview?.tableTextFormats ? undefined
    : new Map(preview.tableTextFormats.map(({ objectId, format }) => [objectId, format])), [preview, shared]);

  const pause = useCallback(() => {
    window.clearTimeout(advanceTimer.current);
    setPlayback(current => current?.playing ? { ...current, playing: false } : current);
  }, []);

  const showFrame = useCallback((index: number, play: boolean) => {
    const frame = frames[index];
    if (!frame) return;
    window.clearTimeout(advanceTimer.current);
    setPlayback({ index, playing: play && index < frames.length - 1 && !document.hidden });
    setSelected([]);
    setCamera(previous => ({ action: 'focus', token: (previous?.token ?? 0) + 1, bounds: frameBox(frame) }));
  }, [frames]);

  const clearPreview = useCallback(() => {
    setPreview(null);
    setCamera(undefined);
    setSelected([]);
    setPlayback(null);
    window.clearTimeout(advanceTimer.current);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const endpoint = replayId === undefined ? `versions/${encodeURIComponent(versionId ?? '')}` : `replays/${encodeURIComponent(replayId)}`;
    const path = `/boards/${encodeURIComponent(boardId)}/${endpoint}`;
    const headers = { 'X-Canevif-Account': accountId, ...(!shared && versionFormatHeaders) };
    let timer: number | undefined;
    let loaded = false;
    let pending = false;
    let blocked = false;
    let recheck = false;
    clearPreview();
    setError('');
    setCheckError(false);

    function deny() {
      blocked = true;
      clearPreview();
      setQuery('');
      setCheckError(false);
      setError(replayUnavailable);
    }

    async function read(metadata = false) {
      if (controller.signal.aborted || pending || blocked) return;
      pending = true;
      window.clearTimeout(timer);
      try {
        if (metadata) {
          const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(8_000)]);
          const data = await request<{ replay: Replay }>(`${path}?metadata=1`, 'GET', undefined, signal, headers);
          if (controller.signal.aborted) return;
          if (data?.replay?.id !== replayId) {
            deny();
            return;
          }
        } else {
          const data = await request<Preview | SharedPreview>(path, 'GET', undefined, controller.signal, headers);
          if (controller.signal.aborted) return;
          if (shared && (!data || typeof data !== 'object' || !('replay' in data) || data.replay?.id !== replayId)) {
            deny();
            return;
          }
          loaded = true;
          setPreview(shared ? data : withCheckedFormats(data));
        }
        if (!controller.signal.aborted) setCheckError(false);
      } catch (failure) {
        if (controller.signal.aborted) return;
        if (shared && accessLost(failure)) {
          deny();
        } else if (metadata) {
          setCheckError(true);
        } else {
          setError(failure instanceof Error ? failure.message : t('La version est indisponible.'));
        }
      } finally {
        pending = false;
        if (shared && loaded && !blocked && !document.hidden && !controller.signal.aborted) {
          if (recheck) {
            recheck = false;
            void read(true);
          } else timer = window.setTimeout(() => void read(true), replayCheckMs);
        }
      }
    }

    function revisit() {
      if (document.hidden) window.clearTimeout(timer);
      else if (pending) recheck = true;
      else if (loaded) void read(true);
    }

    void read();
    if (shared) {
      window.addEventListener('focus', revisit);
      window.addEventListener('pageshow', revisit);
      window.addEventListener('online', revisit);
      document.addEventListener('visibilitychange', revisit);
    }
    return () => {
      controller.abort();
      window.clearTimeout(timer);
      if (shared) {
        window.removeEventListener('focus', revisit);
        window.removeEventListener('pageshow', revisit);
        window.removeEventListener('online', revisit);
        document.removeEventListener('visibilitychange', revisit);
      }
    };
  }, [accountId, attempt, boardId, clearPreview, replayId, request, shared, versionId]);

  useEffect(() => {
    if (!playback?.playing) return;
    const timer = window.setTimeout(() => {
      if (document.hidden) pause();
      else showFrame(playback.index + 1, true);
    }, slideDurationMs);
    advanceTimer.current = timer;
    function onVisibility() { if (document.hidden) pause(); }
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', pause);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', pause);
    };
  }, [pause, playback, showFrame]);

  useEffect(() => {
    const dialog = controls.current?.closest('dialog');
    if (!dialog || !playback || !activeFrame) return;
    const { index } = playback;
    function navigate(event: KeyboardEvent) {
      if (!dialog?.open || event.defaultPrevented || event.isComposing || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
      if (event.target instanceof Element && event.target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"]')) return;
      let next: number;
      switch (event.key) {
        case 'ArrowLeft':
        case 'PageUp': next = index - 1; break;
        case 'ArrowRight':
        case 'PageDown': next = index + 1; break;
        case 'Home': next = 0; break;
        case 'End': next = frames.length - 1; break;
        default: return;
      }
      event.preventDefault();
      event.stopPropagation();
      showFrame(Math.max(0, Math.min(next, frames.length - 1)), false);
    }
    dialog.addEventListener('keydown', navigate);
    return () => dialog.removeEventListener('keydown', navigate);
  }, [activeFrame, frames.length, playback, showFrame]);

  const items = useMemo(() => {
    const text = query.trim().toLocaleLowerCase(locale);
    return preview?.objects.filter(object => `${object.text ?? ''} ${describe(object)}`.toLocaleLowerCase(locale).includes(text)) ?? [];
  }, [describe, preview, query]);
  const selectedTable = useMemo(() => {
    if (shared || selected.length !== 1) return;
    const layout = preview?.tableFields?.find(({ objectId }) => objectId === selected[0]);
    if (!layout) return;
    const table = preview?.objects.find(object => object.id === layout.objectId && object.type === 'table');
    if (table) return { table, layout, headings: parseTableText(table.text)[0] };
  }, [preview, selected, shared]);

  function move(action: 'in' | 'out' | 'fit' | 'center', object?: BoardObject) {
    pause();
    setCamera(previous => ({ action, token: (previous?.token ?? 0) + 1, ...(object && { bounds: object }) }));
    if (object) setSelected([object.id]);
  }

  if (error) return <p className="form-error" role="alert">{error} <button type="button" className="text-button" onClick={() => setAttempt(value => value + 1)}>{t('Réessayer')}</button></p>;
  if (!preview) return <p className="dialog-subtitle" role="status">{t('Chargement de la version…')}</p>;
  const { version, objects } = preview;
  const timelineMilestones = versionId !== undefined && version.kind !== 'automatic' ? preview.timelineMilestones : undefined;
  const surface = preview.background ?? preview.presentation?.background;
  const background = isBoardBackground(surface) ? surface : undefined;
  const index = playback?.index ?? -1;
  const atEnd = index === frames.length - 1;
  const canGoBack = index > 0;
  const canGoForward = index >= 0 && !atEnd;
  const label = index < 0 ? t('Lire les zones') : playback?.playing ? t('Mettre en pause') : atEnd ? t('Relire les zones') : t('Reprendre la lecture');
  const frameTitle = activeFrame?.text?.trim().replace(/\s+/gu, ' ').slice(0, 120);
  const position = activeFrame ? `${t('Zone {number} sur {count}', { number: index + 1, count: frames.length })}${frameTitle ? ` · ${frameTitle}` : ''}`
    : plural(frames.length, '1 zone', '{count} zones', { count: frames.length });
  return <>
    <p className="dialog-subtitle">{t('Révision {revision}', { revision: version.revision })} · {plural(version.objectCount, '1 objet', '{count} objets', { count: version.objectCount })} · {t('Lecture seule')}</p>
    {checkError && <p className="field-hint" role="status">{t('La vérification de l’accès à la relecture est momentanément indisponible.')}</p>}
    {!!frames.length && <div className="version-preview-playback" ref={controls} role="group" aria-label={t('Lecture de la version')}>
      <div className="version-preview-playback-controls">
        <button className="button button-secondary" type="button" aria-disabled={!canGoBack} tabIndex={index < 0 ? -1 : undefined}
          onClick={() => { if (canGoBack) showFrame(index - 1, false); }}>{t('Zone précédente')}</button>
        <button className="button button-secondary" type="button" aria-disabled={!canGoForward} tabIndex={index < 0 ? -1 : undefined}
          onClick={() => { if (canGoForward) showFrame(index + 1, false); }}>{t('Zone suivante')}</button>
        <button className="button button-primary" type="button" onClick={() => {
          if (playback?.playing) pause();
          else showFrame(index < 0 || atEnd ? 0 : index, true);
        }}>{label}</button>
      </div>
      <p className="version-preview-frame-position" role="status">{position}</p>
    </div>}
    <div className="version-preview">
      <div className="version-preview-canvas" role="region" aria-label={t('Canevas de la version')}>
        <Canvas objects={objects} selectedIds={selected} tool="hand" peers={peers} canEdit={false} brushPresets={defaultBrushPresets}
          onSelection={setSelected} onToolChange={idle} onOperation={idle} onPresence={idle} cameraCommand={camera} showCursors={false}
          background={background} richTextFormats={richTextFormats} textBackgrounds={textBackgrounds} tagColors={tagColors} onManualNavigate={playback?.playing ? pause : undefined}/>
      </div>
      <section className="version-preview-outline" aria-label={t('Objets de la version')}>
        <label>{t('Rechercher dans la version')}<input type="search" value={query} onChange={event => setQuery(event.currentTarget.value)}/></label>
        {items.length ? <ul>
          {items.slice(0, 40).map(object => <li key={object.id}><button className="text-button" type="button" aria-pressed={selected.includes(object.id)}
            onClick={() => move('center', object)}>{object.text?.trim().slice(0, 90) || describe(object)}</button></li>)}
        </ul> : <p className="dialog-subtitle">{t('Aucun objet trouvé.')}</p>}
        {items.length > 40 && <p className="dialog-subtitle">{t('Affichage de 40 objets sur {count}.', { count: items.length })}</p>}
      </section>
    </div>
    {selectedTable && <section className="version-preview-table-fields" aria-label={t('Types des colonnes enregistrés')}>
      <h3>{t('Types des colonnes enregistrés')}</h3>
      <dl>
        {selectedTable.layout.fields.map((field, index) => <div key={field.id}>
          <dt>{selectedTable.headings[index]?.trim() || t('Colonne {letter}', { letter: String.fromCharCode(65 + index) })}</dt>
          <dd>{fieldKindLabels[field.kind]}</dd>
        </div>)}
      </dl>
    </section>}
    {selectedTable?.layout.rowLayout && <section className="version-preview-table-fields" aria-label={t('Grille enregistrée')}>
      <h3>{t('Grille enregistrée')}</h3>
      {!tableTextFormats && <p className="field-hint">{t('Les styles des cellules sont inconnus sur ce serveur.')}</p>}
      <TableEditor key={selectedTable.table.id} text={selectedTable.table.text} canEdit={false} canReplicateContent={false}
        columnFields={{ generation: 0, fields: selectedTable.layout.fields, rowLayout: selectedTable.layout.rowLayout }}
        richCells={tableTextFormats && { observedRevision: version.revision, formats: tableTextFormats.get(selectedTable.table.id) ?? null }}
        onSave={() => false}/>
    </section>}
    {timelineMilestones && <details className="version-preview-milestones">
      <summary>{rich('Jalons de la version {count}', { count: <span>{timelineMilestones.length}</span> })}</summary>
      {timelineMilestones.length ? <ul aria-label={t('Jalons enregistrés')} tabIndex={0}>
        {timelineMilestones.map(milestone => {
          const day = parseCalendarDay(milestone.date);
          return <li key={milestone.id}>
            <strong>{milestone.title}</strong>
            <time dateTime={milestone.date}>{day === null ? milestone.date : formatTimelineDate(day)}</time>
            <span>{timelineMilestoneColorLabels[milestone.color]}</span>
          </li>;
        })}
      </ul> : <p className="field-hint">{t('Aucun jalon dans cette version.')}</p>}
    </details>}
    <div className="version-preview-actions">
      <div className="button-row" role="group" aria-label={t('Zoom de la version')}>
        <button className="button button-secondary" type="button" onClick={() => move('out')} aria-label={t('Réduire le zoom de la version')}>−</button>
        <button className="button button-secondary" type="button" onClick={() => move('in')} aria-label={t('Augmenter le zoom de la version')}>+</button>
        <button className="button button-secondary" type="button" onClick={() => move('fit')}>{t('Ajuster la vue')}</button>
      </div>
      {onRestore && <button className="button button-primary" type="button" onClick={onRestore}>{t('Restaurer en copie privée')}</button>}
    </div>
    {versionId !== undefined && comparison && <VersionComparison access={comparison} objects={objects} describe={describe}
      savedFormats={richTextFormats} savedShapeLabels={preview.shapeLabels === true} savedCellFormats={tableTextFormats}/>}
    {versionId !== undefined && frames.length > 0 && <ReplaySharing boardId={boardId} accountId={accountId} versionId={versionId} request={request}/>}
    {versionEmbeds && versionId !== undefined && preview.version.kind !== 'automatic' && <VersionEmbedControls
      boardId={boardId} accountId={accountId} versionId={versionId} versionObjects={preview.objects} request={request}/>}
  </>;
}

export default function VersionPreview(props: Props) {
  return <PreviewContent key={JSON.stringify([props.boardId, props.accountId, props.versionId, props.replayId])} {...props}/>;
}
