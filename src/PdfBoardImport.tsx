import { useId, useLayoutEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import type { BoardObject } from './model';
import PdfPagePreview, { type PdfPreview } from './PdfPagePreview';
import { openPdfImport, parsePdfPageRange, pdfImportLimits, type LocalPdfImport } from './pdf-import';
import { plural, t } from './i18n/text.ts';

type Props = {
  close: () => void;
  create: (name: string, objects: BoardObject[], importId: string) => Promise<void>;
  setImporting: (value: boolean) => void;
};
type Phase = 'opening' | 'previewing' | 'building' | 'posting';
type Attempt = { key: string; id: string; objects: BoardObject[] };
const pdfExtension = /\.pdf$/iu;
const maxMiB = pdfImportLimits.fileBytes / (1024 * 1024);

function release(document: LocalPdfImport | null) {
  if (document) void document.close().catch(() => {});
}

export default function PdfBoardImport({ close, create, setImporting }: Props) {
  const rangeHint = useId();
  const [name, setName] = useState('');
  const [fileName, setFileName] = useState('');
  const [range, setRange] = useState('');
  const [preview, setPreview] = useState<PdfPreview>();
  const [phase, setPhase] = useState<Phase | null>(null);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [error, setError] = useState('');
  const work = useRef<AbortController | null>(null);
  const documentRef = useRef<LocalPdfImport | null>(null);
  const attempt = useRef<Attempt | null>(null);
  const customName = useRef(false);
  const posting = useRef(false);

  useLayoutEffect(() => () => {
    work.current?.abort();
    work.current = null;
    release(documentRef.current);
    documentRef.current = null;
    attempt.current = null;
  }, []);

  async function selectFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (!file || posting.current) return;
    work.current?.abort();
    work.current = null;
    release(documentRef.current);
    documentRef.current = null;
    attempt.current = null;
    setFileName(file.name);
    setPreview(undefined);
    setRange('');
    setError('');
    if (!pdfExtension.test(file.name) || !file.size || file.size > pdfImportLimits.fileBytes) {
      setPhase(null);
      setError(t('Choisissez un fichier PDF non vide de {maxMiB} Mio maximum.', { maxMiB }));
      return;
    }
    if (!customName.current) setName(file.name.replace(pdfExtension, '').trim().slice(0, 120).replace(/\p{Cs}$/u, ''));

    const controller = new AbortController();
    work.current = controller;
    setPhase('opening');
    let document: LocalPdfImport | null = null;
    try {
      document = await openPdfImport(file, controller.signal);
      controller.signal.throwIfAborted();
      const image = await document.preview(1, controller.signal);
      controller.signal.throwIfAborted();
      const { pageCount } = document;
      documentRef.current = document;
      document = null;
      setPreview({ image, page: 1, pageCount });
      if (pageCount <= pdfImportLimits.selectedPages) setRange(pageCount === 1 ? '1' : `1-${pageCount}`);
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : t('Le PDF n’a pas pu être lu.'));
    } finally {
      release(document);
      if (work.current === controller) {
        work.current = null;
        setPhase(null);
      }
    }
  }

  async function turnPage(direction: -1 | 1) {
    const document = documentRef.current;
    if (!document || !preview || work.current || posting.current) return;
    const page = preview.page + direction;
    if (page < 1 || page > preview.pageCount) return;

    const controller = new AbortController();
    work.current = controller;
    setError('');
    setPhase('previewing');
    const current = () => work.current === controller && documentRef.current === document && !controller.signal.aborted;
    try {
      const image = await document.preview(page, controller.signal);
      if (current()) setPreview({ image, page, pageCount: preview.pageCount });
    } catch (cause) {
      if (current()) setError(cause instanceof Error ? cause.message : t('Cette page n’a pas pu être affichée.'));
    } finally {
      if (work.current === controller) {
        work.current = null;
        setPhase(null);
      }
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const document = documentRef.current;
    const boardName = name.trim();
    if (!document || !preview || !boardName || !range.trim() || work.current || posting.current) return;

    const controller = new AbortController();
    work.current = controller;
    setError('');
    try {
      const pages = parsePdfPageRange(range, document.pageCount);
      const key = JSON.stringify([boardName, pages]);
      let prepared = attempt.current;
      if (prepared?.key !== key) {
        setProgress({ done: 0, total: pages.length });
        setPhase('building');
        const objects = await document.build(pages, controller.signal, (done, total) => {
          if (!controller.signal.aborted) setProgress({ done, total });
        });
        controller.signal.throwIfAborted();
        prepared = { key, id: crypto.randomUUID(), objects };
        attempt.current = prepared;
      }
      posting.current = true;
      setPhase('posting');
      setImporting(true);
      await create(boardName, prepared.objects, prepared.id);
    } catch (cause) {
      if (!controller.signal.aborted) {
        setError(cause instanceof Error ? cause.message : t('Le tableau n’a pas pu être créé.'));
      }
    } finally {
      if (work.current === controller) {
        work.current = null;
        setPhase(null);
        if (posting.current) setImporting(false);
      }
      posting.current = false;
    }
  }

  function cancel() {
    if (posting.current) return;
    work.current?.abort();
    close();
  }

  const preparing = phase === 'building' || phase === 'posting';
  const maximumPages = Math.min(preview?.pageCount ?? 0, pdfImportLimits.selectedPages);
  return <form className="stack-form" onSubmit={submit}>
    <p className="dialog-subtitle">{t('Créez un tableau privé. Chaque page choisie devient une image placée dans une zone.')}</p>
    <label>{t('Fichier PDF')}<input type="file" autoFocus accept=".pdf,application/pdf" disabled={preparing}
      onChange={event => void selectFile(event)}/></label>
    {fileName && <p className="field-hint">{fileName}</p>}
    <label>{t('Nom du tableau')}<input required maxLength={120} value={name} disabled={preparing} onChange={event => {
      customName.current = true;
      setName(event.currentTarget.value);
      setError('');
    }}/></label>
    {preview && <div className="office-import-preview">
      <PdfPagePreview preview={preview} busy={phase === 'previewing'} disabled={!!phase} turnPage={direction => void turnPage(direction)}/>
      <div className="stack-form">
        <label>{t('Pages à importer')}<input required maxLength={256} placeholder="1, 3-5" value={range} disabled={preparing}
          aria-describedby={rangeHint} onChange={event => { setRange(event.currentTarget.value); setError(''); }}/></label>
        <p className="field-hint" id={rangeHint}>{plural(maximumPages, 'Saisissez des numéros ou des plages, par exemple 1, 3-5. Choisissez jusqu’à {count} page.', 'Saisissez des numéros ou des plages, par exemple 1, 3-5. Choisissez jusqu’à {count} pages.', { count: maximumPages })}</p>
      </div>
    </div>}
    {phase && <p className="field-hint" role="status">{phase === 'opening' ? t('Lecture du PDF…')
      : phase === 'previewing' ? t('Chargement de l’aperçu…')
      : phase === 'building' ? t('Préparation des pages · {done} sur {total}', { done: progress.done, total: progress.total }) : t('Création du tableau…')}</p>}
    {phase === 'previewing' && <button type="button" className="text-button" onClick={() => work.current?.abort()}>{t('Annuler l’aperçu')}</button>}
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="dialog-actions">
      <button type="button" className="button button-secondary" disabled={phase === 'posting'} onClick={cancel}>{t('Annuler')}</button>
      <button type="submit" className="button button-primary" disabled={!preview || !!phase || !name.trim() || !range.trim()}>{t('Créer le tableau')}</button>
    </div>
  </form>;
}
