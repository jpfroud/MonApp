import { plural, t } from './i18n/text.ts';
export type PdfPreview = { image: string; page: number; pageCount: number };

export default function PdfPagePreview({ preview, busy, disabled, turnPage }: {
  preview: PdfPreview;
  busy: boolean;
  disabled: boolean;
  turnPage: (direction: -1 | 1) => void;
}) {
  return <figure aria-busy={busy}>
    <img src={preview.image} alt={plural(preview.page, 'Aperçu de la première page', 'Aperçu de la page {page}', { page: preview.page })}/>
    <figcaption>
      <span aria-live="polite">{t('Page {page} sur {pageCount}', { page: preview.page, pageCount: preview.pageCount })}</span>
      {preview.pageCount > 1 && <div className="dialog-actions" role="group" aria-label={t('Navigation de l’aperçu PDF')}>
        <button type="button" className="text-button" disabled={disabled || preview.page === 1} onClick={() => turnPage(-1)}>{t('Page précédente')}</button>
        <button type="button" className="text-button" disabled={disabled || preview.page === preview.pageCount} onClick={() => turnPage(1)}>{t('Page suivante')}</button>
      </div>}
    </figcaption>
  </figure>;
}
