import { useCallback, useEffect, useRef, useState } from 'react';
import BoardCoverGallery from './BoardCoverGallery';
import { boardCoverPreview, coverImageBase64 } from './board-cover-preview';
import './board-cover.css';
import { t } from './i18n/text.ts';
export { default as BoardCoverPicker } from './BoardCoverPicker';

export type CoverDraft = { image: string; expectedTag: string | null; presetId?: string };

interface Props {
  sourceUrl?: string;
  coverTag: string | null;
  draft?: CoverDraft;
  setDraft: (value: CoverDraft) => void;
  frames: Array<{ id: string; title: string }>;
  hasArea: boolean;
  autoCaptureArea: boolean;
  selectArea: () => void;
  canWrite: boolean;
  capture: (source: string, signal: AbortSignal) => Promise<Blob>;
  publish: (image: string | null, expectedTag: string | null, signal: AbortSignal) => Promise<void>;
  close: () => void;
}

export default function BoardCoverDialog({ sourceUrl, coverTag, draft, setDraft, frames, hasArea, autoCaptureArea, selectArea, canWrite, capture, publish, close }: Props) {
  const [source, setSource] = useState(autoCaptureArea ? 'area' : 'view');
  const [phase, setPhase] = useState<'preview' | 'publish' | null>(null);
  const [error, setError] = useState('');
  const [galleryOpen, setGalleryOpen] = useState(false);
  const operation = useRef<AbortController | null>(null);
  const capturedArea = useRef(false);
  useEffect(() => () => operation.current?.abort(), []);

  const preview = useCallback(async (image: (signal: AbortSignal) => Promise<Blob>, presetId?: string) => {
    if (!canWrite || phase === 'publish') return;
    operation.current?.abort();
    const controller = new AbortController();
    operation.current = controller;
    const { signal } = controller;
    setPhase('preview');
    setError('');
    try {
      const value = await boardCoverPreview(await image(signal), signal);
      if (!signal.aborted) setDraft({ image: value, expectedTag: coverTag, presetId });
    } catch (failure) {
      if (!signal.aborted) setError(failure instanceof Error ? failure.message : t('L’aperçu de la couverture est indisponible.'));
    } finally {
      if (operation.current === controller && !signal.aborted) setPhase(null);
    }
  }, [canWrite, coverTag, phase, setDraft]);

  useEffect(() => {
    if (!autoCaptureArea || !canWrite || capturedArea.current) return;
    let closed = false;
    queueMicrotask(() => {
      if (closed || capturedArea.current) return;
      capturedArea.current = true;
      void preview(signal => capture('area', signal));
    });
    return () => { closed = true; };
  }, [autoCaptureArea, canWrite, capture, preview]);

  async function save(removed = false) {
    if (!canWrite || phase || (!removed && (!draft || draft.expectedTag !== coverTag)) || (removed && !coverTag)) return;
    const controller = new AbortController();
    operation.current = controller;
    setPhase('publish');
    setError('');
    try {
      await publish(removed || !draft ? null : coverImageBase64(draft.image), coverTag, controller.signal);
      if (!controller.signal.aborted) close();
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : t('La couverture n’a pas pu être enregistrée.'));
    } finally {
      if (!controller.signal.aborted) setPhase(null);
    }
  }

  const stale = draft && draft.expectedTag !== coverTag;
  const image = draft?.image ?? sourceUrl;
  return <form className="stack-form board-cover-form" onSubmit={event => { event.preventDefault(); void save(); }}>
    <figure className="board-cover-stage">
      {image ? <img src={image} alt={t('Aperçu de la couverture')} width={480} height={270}/> : <div className="board-cover-empty">{t('Couverture par défaut')}</div>}
    </figure>
    <div className="board-cover-options">
      <label>{t('Zone du tableau')}<select value={source} disabled={phase === 'publish'} onChange={event => setSource(event.currentTarget.value)}>
        <option value="view">{t('Vue actuelle')}</option>
        {hasArea && <option value="area">{t('Zone sélectionnée')}</option>}
        {frames.map(({ id, title }) => <option key={id} value={id}>{title}</option>)}
      </select></label>
      <button type="button" className="button button-secondary" disabled={!canWrite || phase === 'publish'} onClick={() => void preview(signal => capture(source, signal))}>{t('Capturer l’aperçu')}</button>
      <button type="button" className="button button-secondary" disabled={!canWrite || phase === 'publish'} onClick={selectArea}>{t('Sélectionner une zone')}</button>
    </div>
    <label>{t('Image depuis cet appareil')}<input type="file" accept="image/jpeg,image/png,image/gif,image/webp,image/avif,image/bmp" disabled={!canWrite || phase === 'publish'}
      onChange={event => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = '';
        if (file) void preview(async () => file);
      }}/></label>
    <details className="board-cover-illustrations" onToggle={event => setGalleryOpen(event.currentTarget.open)}>
      <summary>{t('Illustrations Canevif')}</summary>
      {galleryOpen && <BoardCoverGallery selected={draft?.presetId} disabled={!canWrite || phase === 'publish'}
        onChoose={(id, picture) => { void preview(picture, id); }}/>}
    </details>
    {stale && <p className="field-hint" role="status">{t('La couverture a changé depuis cet aperçu. Préparez un nouvel aperçu avant d’enregistrer.')}</p>}
    {phase && <p className="field-hint" role="status">{phase === 'preview' ? t('Préparation de l’aperçu…') : t('Enregistrement de la couverture…')}</p>}
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="dialog-actions">
      {sourceUrl && <button type="button" className="button button-secondary" disabled={!canWrite || !!phase} onClick={() => void save(true)}>{t('Retirer la couverture')}</button>}
      <button type="button" className="button button-secondary" onClick={close} disabled={phase === 'publish'}>{t('Annuler')}</button>
      <button type="submit" className="button button-primary" disabled={!canWrite || !draft || Boolean(stale) || !!phase}>{t('Enregistrer la couverture')}</button>
    </div>
  </form>;
}
