import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import PdfPagePreview, { type PdfPreview } from '../PdfPagePreview';
import { downloadFile } from '../board-files';
import type { BoardObject } from '../model';
import type { LocalPdfImport } from '../pdf-import';
import { Dialog } from '../ui';
import { blockedFileMessage, byteSize, fileFormat, knownFile } from './file-tiles';
import './files.css';
import { t } from '../i18n/text.ts';

/** Ouvre le fichier d’une tuile : un PDF page à page, un son à écouter, tout autre fichier à télécharger après son nom et sa taille. */
export default function FileViewer({ tile, read, extract, close, restoreFocus }: {
  tile: BoardObject;
  read: (id: string, signal: AbortSignal) => Promise<Blob>;
  /** Absent si cette personne ne peut pas poser de pages. */
  extract?: () => void;
  close: () => void;
  restoreFocus: HTMLElement | null;
}) {
  const id = tile.attachmentId ?? '';
  const file = knownFile(id);
  const name = file?.name ?? tile.text ?? t('Fichier');
  const { kind, label, mediaType } = fileFormat(tile);
  const blocked = file?.blocked === true;
  const loads = !blocked && (kind === 'pdf' || kind === 'audio');
  const [content, setContent] = useState<Blob>();
  const [sound, setSound] = useState('');
  const [page, setPage] = useState<PdfPreview>();
  const [busy, setBusy] = useState(loads);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const pdf = useRef<LocalPdfImport>(undefined);
  const life = useRef<AbortController>(undefined);

  useLayoutEffect(() => {
    const controller = new AbortController();
    life.current = controller;
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!loads) return;
    const controller = new AbortController();
    const { signal } = controller;
    let opened: LocalPdfImport | undefined;
    let url = '';
    async function open() {
      try {
        const bytes = await read(id, AbortSignal.any([signal, AbortSignal.timeout(60_000)]));
        signal.throwIfAborted();
        setContent(bytes);
        if (kind === 'audio') {
          url = URL.createObjectURL(new Blob([bytes], { type: mediaType }));
          setSound(url);
          return;
        }
        const { openPdfImport } = await import('../pdf-import');
        opened = await openPdfImport(new File([bytes], 'document.pdf', { type: 'application/pdf' }), signal);
        pdf.current = opened;
        const image = await opened.read(1, signal);
        signal.throwIfAborted();
        setPage({ image, page: 1, pageCount: opened.pageCount });
      } catch (failure) {
        if (!signal.aborted) setError(failure instanceof Error && !(failure instanceof TypeError) && failure.name !== 'TimeoutError' ? failure.message : t('Le fichier n’a pas pu être ouvert.'));
      } finally { if (!signal.aborted) setBusy(false); }
    }
    void open();
    return () => {
      controller.abort();
      if (opened) void opened.close().catch(() => {});
      if (url) URL.revokeObjectURL(url);
    };
  }, [id, kind, loads, mediaType, read]);

  async function turn(direction: -1 | 1) {
    const signal = life.current?.signal;
    if (!pdf.current || !page || busy || !signal) return;
    const number = page.page + direction;
    setBusy(true);
    setError('');
    try {
      const image = await pdf.current.read(number, signal);
      if (!signal.aborted) setPage({ ...page, image, page: number });
    } catch { if (!signal.aborted) setError(t('Cette page n’a pas pu être affichée.')); }
    finally { if (!signal.aborted) setBusy(false); }
  }

  // Le focus s’ouvre sur « Fermer », hors de ce contenu : les flèches s’écoutent dans toute la page.
  const arrows = useRef<(event: KeyboardEvent) => void>(undefined);
  useLayoutEffect(() => {
    arrows.current = event => {
      if (kind !== 'pdf' || !page || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return;
      const direction = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : undefined;
      if (!direction || page.page + direction < 1 || page.page + direction > page.pageCount) return;
      event.preventDefault();
      void turn(direction);
    };
  });
  useEffect(() => {
    const listen = (event: KeyboardEvent) => arrows.current?.(event);
    window.addEventListener('keydown', listen);
    return () => window.removeEventListener('keydown', listen);
  }, []);

  async function download() {
    const signal = life.current?.signal;
    if (!signal) return;
    setNotice('');
    setError('');
    try {
      const bytes = content ?? await read(id, AbortSignal.any([signal, AbortSignal.timeout(60_000)]));
      if (signal.aborted) return;
      downloadFile(bytes, name);
      setNotice(t('Téléchargement lancé.'));
    } catch (failure) { if (!signal.aborted) setError(failure instanceof Error && !(failure instanceof TypeError) ? failure.message : t('Le téléchargement a échoué.')); }
  }

  return <Dialog title={kind === 'pdf' ? t('Document PDF') : kind === 'audio' ? t('Son') : t('Fichier')} icon="document" wide={kind === 'pdf'} restoreFocus={restoreFocus} onClose={close}>
    <div className="file-viewer">
      <p className="file-viewer__name"><strong><bdi>{name}</bdi></strong><span>{label}{file && ` · ${byteSize(file.byteLength)}`}</span></p>
      {loads && <div className={`file-viewer__content file-viewer__content--${kind}`}>
        {busy && !page && !sound && <p role="status">{t('Ouverture du fichier…')}</p>}
        {page && <PdfPagePreview preview={page} busy={busy} disabled={busy} turnPage={direction => void turn(direction)}/>}
        {sound && <audio src={sound} controls aria-label={name} onError={() => setError(t('Ce navigateur ne peut pas lire ce son.'))}/>}
        {error && !page && !sound && <p className="form-error" role="alert">{error}</p>}
      </div>}
      {blocked && <p role="status">{blockedFileMessage}</p>}
      {error && (!loads || page || sound) && <p className="form-error" role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      {!blocked && <div className="dialog-actions">
        {extract && kind === 'pdf' && <button type="button" className="button button-secondary" onClick={extract}>{t('Extraire les pages')}</button>}
        <button type="button" className="button button-primary" onClick={() => void download()}>{t('Télécharger')}</button>
      </div>}
    </div>
  </Dialog>;
}
