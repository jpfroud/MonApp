export type PdfPreview = { image: string; page: number; pageCount: number };

export default function PdfPagePreview({ preview, busy, disabled, turnPage }: {
  preview: PdfPreview;
  busy: boolean;
  disabled: boolean;
  turnPage: (direction: -1 | 1) => void;
}) {
  return <figure aria-busy={busy}>
    <img src={preview.image} alt={preview.page === 1 ? 'Aperçu de la première page' : `Aperçu de la page ${preview.page}`}/>
    <figcaption>
      <span aria-live="polite">Page {preview.page} sur {preview.pageCount}</span>
      {preview.pageCount > 1 && <div className="dialog-actions" role="group" aria-label="Navigation de l’aperçu PDF">
        <button type="button" className="text-button" disabled={disabled || preview.page === 1} onClick={() => turnPage(-1)}>Page précédente</button>
        <button type="button" className="text-button" disabled={disabled || preview.page === preview.pageCount} onClick={() => turnPage(1)}>Page suivante</button>
      </div>}
    </figcaption>
  </figure>;
}
