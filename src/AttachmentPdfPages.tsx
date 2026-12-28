import { useId, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import PdfPagePreview, { type PdfPreview } from './PdfPagePreview';
import { attachmentRequest } from './board-attachment-request';
import type { Point } from './model';
import type { LocalPdfImport, PdfCanvasPage } from './pdf-import';
import { plural, t } from './i18n/text.ts';
import { rich } from './i18n/rich';
import { downloadWaitMs } from '../server/transfer-pace.mjs';

export type AttachmentPdfSource = { id: string; name: string; version: number; byteLength: number };
/** `point` est le coin de la première page. */
export type AttachmentPageAnchor = { point: Point; authorize: () => boolean };
/** Pose les pages d’un seul geste, que « Annuler » retire en une fois ; « false » si le tableau n’est pas modifiable. */
/** `beside` : la première page se pose à côté de cette tuile ; sinon les pages cherchent une place libre. */
export type PlacePdfPages = (pages: PdfCanvasPage[], corner: Point, beside: boolean) => boolean;

type Props = {
  file: AttachmentPdfSource;
  boardPath: string;
  accountId: string;
  getViewCenter: () => { x: number; y: number };
  anchor?: AttachmentPageAnchor;
  place: PlacePdfPages;
  close: () => void;
};

type PdfEngine = typeof import('./pdf-import');
type Phase = 'opening' | 'previewing' | 'preparing';

function transferError(cause: unknown, fallback: string) {
  if (cause instanceof DOMException && cause.name === 'TimeoutError') return t('Le transfert a pris trop de temps. Réessayez.');
  return cause instanceof Error && !(cause instanceof TypeError) ? cause.message : fallback;
}

export default function AttachmentPdfPages({ file, boardPath, accountId, getViewCenter, anchor, place, close }: Props) {
  const titleId = useId();
  const hintId = useId();
  const title = useRef<HTMLHeadingElement | null>(null);
  const source = useRef<{ pdf: LocalPdfImport; engine: PdfEngine } | null>(null);
  const work = useRef<AbortController | null>(null);
  const [phase, setPhase] = useState<Phase | null>('opening');
  const [preview, setPreview] = useState<PdfPreview>();
  const [range, setRange] = useState('');
  const [error, setError] = useState('');
  const [maxPages, setMaxPages] = useState(0);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const fileId = encodeURIComponent(file.id);
  const version = `"${file.version}"`;

  useLayoutEffect(() => {
    title.current?.focus({ preventScroll: true });
    const controller = new AbortController();
    work.current = controller;
    const signal = controller.signal;
    async function open() {
      let pending: LocalPdfImport | undefined;
      try {
        if (anchor && !anchor.authorize()) return;
        const transfer = AbortSignal.any([signal, AbortSignal.timeout(downloadWaitMs)]);
        const [engine, response] = await Promise.all([import('./pdf-import'), attachmentRequest(`${boardPath}/attachments/${fileId}`, {
          signal: transfer, headers: { 'X-Canevif-Account': accountId },
        }, t('Le PDF du tableau est indisponible.'))]);
        transfer.throwIfAborted();
        if (response.headers.get('ETag') !== version || Number(response.headers.get('Content-Length')) !== file.byteLength) {
          throw new Error(t('Ce fichier a changé. Ouvrez-le de nouveau.'));
        }
        const bytes = await response.blob();
        transfer.throwIfAborted();
        if (anchor && !anchor.authorize()) return;
        if (bytes.size !== file.byteLength) throw new Error(t('Le PDF n’a pas été reçu en entier.'));
        pending = await engine.openPdfImport(new File([bytes], file.name, { type: 'application/pdf' }), signal);
        const image = await pending.preview(1, signal);
        signal.throwIfAborted();
        if (anchor && !anchor.authorize()) return;
        const { pageCount } = pending;
        source.current = { pdf: pending, engine };
        pending = undefined;
        setPreview({ image, page: 1, pageCount });
        const limit = engine.pdfImportLimits.selectedPages;
        setMaxPages(Math.min(pageCount, limit));
        if (pageCount <= limit) setRange(pageCount === 1 ? '1' : `1-${pageCount}`);
      } catch (cause) {
        if (!signal.aborted) setError(transferError(cause, t('Le PDF du tableau n’a pas pu être lu.')));
      } finally {
        if (pending) void pending.close().catch(() => {});
        if (work.current === controller) {
          work.current = null;
          setPhase(null);
        }
      }
    }
    void open();
    return () => {
      controller.abort();
      work.current?.abort();
      work.current = null;
      const pdf = source.current?.pdf;
      if (pdf) void pdf.close().catch(() => {});
      source.current = null;
    };
  }, [accountId, anchor, boardPath, file.byteLength, file.name, fileId, version]);

  async function turnPage(direction: -1 | 1) {
    const pdf = source.current?.pdf;
    if (!pdf || !preview || work.current || (anchor && !anchor.authorize())) return;
    const page = preview.page + direction;
    if (page < 1 || page > preview.pageCount) return;
    const controller = new AbortController();
    work.current = controller;
    setError('');
    setPhase('previewing');
    try {
      const image = await pdf.preview(page, controller.signal);
      controller.signal.throwIfAborted();
      if (anchor && !anchor.authorize()) return;
      setPreview({ ...preview, image, page });
    } catch (cause) {
      if (!controller.signal.aborted) setError(transferError(cause, t('Cette page n’a pas pu être affichée.')));
    } finally {
      if (work.current === controller) {
        work.current = null;
        setPhase(null);
      }
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const document = source.current;
    if (!document || !range.trim() || work.current || (anchor && !anchor.authorize())) return;
    const controller = new AbortController();
    work.current = controller;
    setError('');
    try {
      const pages = document.engine.parsePdfPageRange(range, document.pdf.pageCount);
      setProgress({ done: 0, total: pages.length });
      setPhase('preparing');
      const picked = await document.pdf.compactPages(pages, controller.signal, (done, total) => setProgress({ done, total }));
      controller.signal.throwIfAborted();
      if (anchor && !anchor.authorize()) return;
      const center = getViewCenter();
      const corner = anchor?.point ?? { x: center.x - picked[0].w / 2, y: center.y - picked[0].h / 2 };
      if (!place(picked, corner, Boolean(anchor))) throw new Error(t('Le tableau n’est pas modifiable pour l’instant. Réessayez.'));
    } catch (cause) {
      if (!controller.signal.aborted) setError(transferError(cause, t('Les pages n’ont pas pu être placées. Réessayez.')));
    } finally {
      if (work.current === controller) {
        work.current = null;
        setPhase(null);
      }
    }
  }

  const preparing = phase === 'preparing';
  return <section className="board-attachments-section" aria-labelledby={titleId}>
    <h3 id={titleId} ref={title} tabIndex={-1}>{t('Extraire des pages du PDF')}</h3>
    <form className="stack-form" onSubmit={submit}>
      <p className="dialog-subtitle">{rich('{name} reste dans les fichiers. Les pages choisies se posent sur le tableau, chacune dans sa zone. Une seule annulation les retire toutes.', { name: <bdi>{file.name}</bdi> })}</p>
      {preview && <div className="office-import-preview">
        <PdfPagePreview preview={preview} busy={phase === 'previewing'} disabled={!!phase} turnPage={direction => void turnPage(direction)}/>
        <div className="stack-form">
          <label>{t('Pages à placer')}<input required maxLength={240} placeholder="1, 3-5" value={range} disabled={preparing}
            aria-describedby={hintId} onChange={event => { setRange(event.currentTarget.value); setError(''); }}/></label>
          <p className="field-hint" id={hintId}>{plural(maxPages, 'Utilisez des numéros ou des plages. Jusqu’à {count} page selon le poids des images.', 'Utilisez des numéros ou des plages. Jusqu’à {count} pages selon le poids des images.', { count: maxPages })}</p>
        </div>
      </div>}
      {phase && <p className="field-hint" role="status">{phase === 'opening' ? t('Lecture du PDF…')
        : phase === 'previewing' ? t('Chargement de l’aperçu…')
        : t('Préparation des pages · {done} sur {total}', { done: progress.done, total: progress.total })}</p>}
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="dialog-actions">
        <button type="button" className="button button-secondary" onClick={close}>{t('Annuler')}</button>
        <button type="submit" className="button button-primary" disabled={!preview || !!phase || !range.trim()}>{t('Placer les pages')}</button>
      </div>
    </form>
  </section>;
}
