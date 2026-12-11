import { useId, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import PdfPagePreview, { type PdfPreview } from './PdfPagePreview';
import { attachmentRequest } from './board-attachment-request';
import type { Point } from './model';
import type { LocalPdfImport, PdfCanvasPage } from './pdf-import';

export type AttachmentPdfSource = { id: string; name: string; version: number; byteLength: number };
export type AttachmentPageAnchor = { point: Point; authorize: () => boolean };

type Props = {
  file: AttachmentPdfSource;
  boardPath: string;
  accountId: string;
  draftScope: string;
  getViewCenter: () => { x: number; y: number };
  anchor?: AttachmentPageAnchor;
  attempts: AttachmentPageAttempts;
  onPublishing: (publishing: boolean) => void;
  onPublished: (receipt: AttachmentPageReceipt) => void;
  close: () => void;
};

type PdfEngine = typeof import('./pdf-import');
type Phase = 'opening' | 'previewing' | 'preparing' | 'publishing';
type Placement = { requestId: string; x: number; y: number; pages: PdfCanvasPage[] };
export type AttachmentPageReceipt = { objectIds: string[]; firstRevision: number; lastRevision: number };
export type AttachmentPageAttempts = Map<string, { fileId: string; fileVersion: number; scope: string; data: Placement }>;

function transferError(cause: unknown, fallback: string) {
  if (cause instanceof DOMException && cause.name === 'TimeoutError') return 'Le transfert a pris trop de temps. Réessayez.';
  return cause instanceof Error && !(cause instanceof TypeError) ? cause.message : fallback;
}

export default function AttachmentPdfPages({ file, boardPath, accountId, draftScope, getViewCenter, anchor, attempts, onPublishing, onPublished, close }: Props) {
  const titleId = useId();
  const hintId = useId();
  const title = useRef<HTMLHeadingElement | null>(null);
  const source = useRef<{ pdf: LocalPdfImport; engine: PdfEngine } | null>(null);
  const work = useRef<AbortController | null>(null);
  const posting = useRef(false);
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
        const transfer = AbortSignal.any([signal, AbortSignal.timeout(25_000)]);
        const [engine, response] = await Promise.all([import('./pdf-import'), attachmentRequest(`${boardPath}/attachments/${fileId}`, {
          signal: transfer, headers: { 'X-MonApp-Account': accountId },
        }, 'Le PDF du tableau est indisponible.')]);
        transfer.throwIfAborted();
        if (response.headers.get('ETag') !== version || Number(response.headers.get('Content-Length')) !== file.byteLength) {
          throw new Error('Ce fichier a changé. Ouvrez-le de nouveau.');
        }
        const bytes = await response.blob();
        transfer.throwIfAborted();
        if (anchor && !anchor.authorize()) return;
        if (bytes.size !== file.byteLength) throw new Error('Le PDF n’a pas été reçu en entier.');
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
        if (!signal.aborted) setError(transferError(cause, 'Le PDF du tableau n’a pas pu être lu.'));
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
      if (posting.current) onPublishing(false);
      posting.current = false;
    };
  }, [accountId, anchor, boardPath, file.byteLength, file.name, fileId, onPublishing, version]);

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
      if (!controller.signal.aborted) setError(transferError(cause, 'Cette page n’a pas pu être affichée.'));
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
    if (!document || !range.trim() || work.current || posting.current || (anchor && !anchor.authorize())) return;
    const controller = new AbortController();
    work.current = controller;
    setError('');
    try {
      const pages = document.engine.parsePdfPageRange(range, document.pdf.pageCount);
      const key = JSON.stringify([draftScope, file.id, file.version, pages]);
      let prepared = attempts.get(key);
      if (!prepared) {
        setProgress({ done: 0, total: pages.length });
        setPhase('preparing');
        const picked = await document.pdf.compactPages(pages, controller.signal, (done, total) => setProgress({ done, total }));
        controller.signal.throwIfAborted();
        if (anchor && !anchor.authorize()) return;
        const center = anchor?.point ?? getViewCenter();
        const coordinate = (value: number) => Math.max(-99_990_000, Math.min(99_990_000, Math.round(value)));
        prepared = { fileId: file.id, fileVersion: file.version, scope: draftScope, data: { requestId: crypto.randomUUID(), pages: picked,
          x: coordinate(center.x - picked[0].w / 2), y: coordinate(center.y - picked[0].h / 2) } };
        const oldest = attempts.keys().next().value;
        if (attempts.size >= 4 && oldest) attempts.delete(oldest);
        attempts.set(key, prepared);
      }
      posting.current = true;
      setPhase('publishing');
      onPublishing(true);
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(25_000)]);
      const response = await attachmentRequest(`${boardPath}/attachment-pages/${fileId}`, {
        method: 'POST', body: JSON.stringify(prepared.data), signal,
        headers: { 'Content-Type': 'application/json', 'X-MonApp-Account': accountId, 'X-MonApp-Draft-Scope': draftScope, 'If-Match': version },
      }, 'Les pages n’ont pas pu être placées.');
      const receipt = await response.json() as AttachmentPageReceipt;
      signal.throwIfAborted();
      if (!Array.isArray(receipt.objectIds) || receipt.objectIds.length !== pages.length * 2 || !receipt.objectIds.every(id => typeof id === 'string')
        || !Number.isSafeInteger(receipt.firstRevision) || !Number.isSafeInteger(receipt.lastRevision)
        || receipt.firstRevision < 1 || receipt.lastRevision !== receipt.firstRevision + receipt.objectIds.length - 1) {
        throw new Error('La confirmation est incomplète. Réessayez avec la même sélection.');
      }
      attempts.delete(key);
      onPublished(receipt);
    } catch (cause) {
      if (!controller.signal.aborted) setError(transferError(cause, 'Les pages n’ont pas pu être placées. Réessayez.'));
    } finally {
      if (work.current === controller) {
        work.current = null;
        setPhase(null);
        if (posting.current) onPublishing(false);
        posting.current = false;
      }
    }
  }

  const preparing = phase === 'preparing' || phase === 'publishing';
  return <section className="board-attachments-section" aria-labelledby={titleId}>
    <h3 id={titleId} ref={title} tabIndex={-1}>Extraire des pages du PDF</h3>
    <form className="stack-form" onSubmit={submit}>
      <p className="dialog-subtitle"><bdi>{file.name}</bdi> reste dans les fichiers. Les pages choisies deviennent des images dans des cadres sur ce tableau.</p>
      {preview && <div className="office-import-preview">
        <PdfPagePreview preview={preview} busy={phase === 'previewing'} disabled={!!phase} turnPage={direction => void turnPage(direction)}/>
        <div className="stack-form">
          <label>Pages à placer<input required maxLength={240} placeholder="1, 3-5" value={range} disabled={preparing}
            aria-describedby={hintId} onChange={event => { setRange(event.currentTarget.value); setError(''); }}/></label>
          <p className="field-hint" id={hintId}>Utilisez des numéros ou des plages. Jusqu’à {maxPages} {maxPages === 1 ? 'page' : 'pages'} selon le poids des images.</p>
        </div>
      </div>}
      {phase && <p className="field-hint" role="status">{phase === 'opening' ? 'Lecture du PDF…'
        : phase === 'previewing' ? 'Chargement de l’aperçu…'
        : phase === 'preparing' ? `Préparation des pages · ${progress.done} sur ${progress.total}` : 'Placement des pages…'}</p>}
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="dialog-actions">
        <button type="button" className="button button-secondary" disabled={phase === 'publishing'} onClick={close}>Annuler</button>
        <button type="submit" className="button button-primary" disabled={!preview || !!phase || !range.trim()}>Placer les pages</button>
      </div>
    </form>
  </section>;
}
