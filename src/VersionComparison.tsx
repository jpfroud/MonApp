import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { BoardObject } from './model';
import { compareVersionObjects, versionChangesPageSize, type VersionChanges } from './version-comparison';
import type { BoardCellTextFormat, BoardLabelTextFormat } from '../server/board-rich-text.mjs';
import { t } from './i18n/text.ts';

type Category = keyof VersionChanges;
const categories: { id: Category; label: string }[] = [
  { id: 'added', label: t('Ajoutés') }, { id: 'modified', label: t('Modifiés') }, { id: 'removed', label: t('Retirés') },
];

export type VersionNoteRestore = { operationId: string; objectId: string; expectedText: string | null;
  expectedTextFormat?: BoardLabelTextFormat | null };

export type VersionComparisonAccess = {
  available: boolean;
  liveRevision: number;
  canRead: () => boolean;
  restoreNote: (input: VersionNoteRestore, signal: AbortSignal) => Promise<void>;
  read: () => { revision: number; objects: ReadonlyMap<string, BoardObject>;
    textFormats?: ReadonlyMap<string, BoardLabelTextFormat>; shapeLabels?: boolean;
    tableTextFormats?: ReadonlyMap<string, BoardCellTextFormat> } | undefined;
};

type ComparisonProps = {
  access: VersionComparisonAccess;
  objects: readonly BoardObject[];
  describe: (object: BoardObject) => string;
  savedFormats?: ReadonlyMap<string, BoardLabelTextFormat>;
  savedShapeLabels?: boolean;
  savedCellFormats?: ReadonlyMap<string, BoardCellTextFormat>;
};

export default function VersionComparison(props: ComparisonProps) {
  const { access } = props;
  if (!access.available) return <p className="field-hint">{t('La comparaison est disponible sur un tableau en direct, hors atelier privé.')}</p>;
  return <AvailableComparison {...props}/>;
}

function AvailableComparison({ access, objects, describe, savedFormats, savedShapeLabels, savedCellFormats }: ComparisonProps) {
  const [result, setResult] = useState<{ revision: number; changes: VersionChanges; shapeStylesUnavailable: boolean; cellStylesUnavailable: boolean }>();
  const [category, setCategory] = useState<Category>('added');
  const [page, setPage] = useState(0);
  const [unavailable, setUnavailable] = useState(false);
  const [restoration, setRestoration] = useState<VersionNoteRestore & { error?: string }>();
  const [restoring, setRestoring] = useState(false);
  const [restored, setRestored] = useState(false);
  const inFlight = useRef<AbortController | null>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const compareButton = useRef<HTMLButtonElement>(null);
  useEffect(() => () => inFlight.current?.abort(), []);
  useLayoutEffect(() => {
    if (restored && !restoring) compareButton.current?.focus();
  }, [restored, restoring]);

  const entries = result?.changes[category] ?? [];
  const first = page * versionChangesPageSize;
  const last = Math.min(first + versionChangesPageSize, entries.length);
  const noChanges = result && categories.every(({ id }) => !result.changes[id].length);

  function compare() {
    setRestoration(undefined);
    setRestored(false);
    const scene = access.read();
    setUnavailable(!scene);
    if (!scene) {
      setResult(undefined);
      return;
    }
    const shapeLabels = Boolean(savedShapeLabels && scene.shapeLabels && savedFormats && scene.textFormats);
    const formats = savedFormats && scene.textFormats ? { saved: savedFormats, current: scene.textFormats, shapeLabels } : undefined;
    const cellFormats = savedCellFormats && scene.tableTextFormats ? { saved: savedCellFormats, current: scene.tableTextFormats } : undefined;
    const changes = compareVersionObjects(objects, scene.objects, describe, formats, cellFormats);
    const shapeStylesUnavailable = !shapeLabels && objects.some(({ id, type }) =>
      (type === 'rect' || type === 'ellipse') && scene.objects.get(id)?.type === type);
    const cellStylesUnavailable = !cellFormats && objects.some(({ id, type }) => type === 'table' && scene.objects.get(id)?.type === type);
    setResult({ revision: scene.revision, changes, shapeStylesUnavailable, cellStylesUnavailable });
    setCategory(categories.find(({ id }) => changes[id].length)?.id ?? 'added');
    setPage(0);
  }

  function showPage(nextCategory: Category, nextPage: number) {
    if (inFlight.current) return;
    setRestoration(undefined);
    if (!access.canRead()) {
      setResult(undefined);
      setUnavailable(true);
      return;
    }
    setCategory(nextCategory);
    setPage(nextPage);
  }

  async function restoreNote() {
    if (!restoration || inFlight.current) return;
    if (!access.canRead()) {
      setRestoration(undefined);
      setResult(undefined);
      setUnavailable(true);
      return;
    }
    const controller = new AbortController();
    inFlight.current = controller;
    setRestoring(true);
    try {
      const { operationId, objectId, expectedText, expectedTextFormat } = restoration;
      await access.restoreNote({ operationId, objectId, expectedText,
        ...(expectedTextFormat !== undefined && { expectedTextFormat }) }, controller.signal);
      if (controller.signal.aborted) return;
      setRestoration(undefined);
      setResult(undefined);
      setRestored(true);
    } catch (error) {
      if (!controller.signal.aborted) {
        setRestoration({ ...restoration, error: error instanceof Error ? error.message : t('Le texte n’a pas pu être rétabli.') });
      }
    } finally {
      if (inFlight.current === controller) inFlight.current = null;
      if (!controller.signal.aborted) setRestoring(false);
    }
  }

  return <section className="version-comparison" aria-label={t('Comparaison avec le tableau actuel')}>
    <button className="button button-secondary" type="button" ref={compareButton} disabled={restoring} onClick={compare}>
      {result ? t('Recalculer la comparaison') : t('Comparer au tableau actuel')}
    </button>
    {restored && <p className="field-hint" role="status">{t('Texte de la note rétabli.')}</p>}
    {unavailable && <p className="field-hint" role="status">{t('La scène confirmée est momentanément indisponible.')}</p>}
    {result && <>
      <p className="field-hint" role="status">{t('Révision comparée {revision}', { revision: result.revision })}
        {access.liveRevision > result.revision && <> · {t('Le tableau a changé depuis cette comparaison.')}</>}
      </p>
      {result.shapeStylesUnavailable && <p className="field-hint">{t('La comparaison des styles des libellés de forme est indisponible sur ce serveur.')}</p>}
      {result.cellStylesUnavailable && <p className="field-hint">{t('La comparaison des styles des cellules est indisponible sur ce serveur.')}</p>}
      {noChanges ? <p>{t('Aucun changement d’objet.')}</p> : <>
        <div className="version-comparison-filters" role="group" aria-label={t('Types de changement')}>
          {categories.map(({ id, label }) => <button key={id} type="button" className="button button-secondary"
            aria-pressed={category === id} disabled={restoring} onClick={() => showPage(id, 0)}>{label} ({result.changes[id].length})</button>)}
        </div>
        {entries.length ? <ul aria-label={t('Objets comparés')}>
          {entries.slice(first, last).map(({ id, before, after, expectedNoteText, expectedNoteFormat, noteFormatChanged, cellFormatChanged }) => <li key={id}>
            {before !== undefined && after !== undefined && before !== after ? <>
              <div><small>{t('Version enregistrée')}</small> <bdi>{before}</bdi></div>
              <div><small>{t('Tableau actuel')}</small> <bdi>{after}</bdi></div>
            </> : <bdi>{after ?? before}</bdi>}
            {noteFormatChanged && <div><small>{t('Mise en forme modifiée')}</small></div>}
            {cellFormatChanged && <div><small>{t('Mise en forme des cellules modifiée')}</small></div>}
            {expectedNoteText !== undefined && <>
              <button className="button button-secondary" type="button" disabled={restoring}
                onClick={event => {
                  trigger.current = event.currentTarget;
                  if (restoration?.objectId !== id && access.canRead()) setRestoration({ operationId: crypto.randomUUID(), objectId: id,
                    expectedText: expectedNoteText, ...(expectedNoteFormat !== undefined && { expectedTextFormat: expectedNoteFormat }) });
                }}>{t('Rétablir le texte')}</button>
                {restoration?.objectId === id && <div role="group" aria-label={t('Confirmer le rétablissement du texte')}>
                  <p className="field-hint">{t('Rétablir le texte de cette note depuis la version enregistrée ?')}</p>
                  <button className="button button-secondary" type="button" disabled={restoring} autoFocus onClick={() => {
                    setRestoration(undefined);
                    trigger.current?.focus();
                  }}>{t('Annuler')}</button>
                  <button className="button button-primary" type="button" disabled={restoring} onClick={() => void restoreNote()}>
                    {restoring ? t('Rétablissement…') : t('Confirmer le rétablissement')}
                  </button>
                  {restoration.error && <p className="form-error" role="alert">{restoration.error}</p>}
                </div>}
            </>}
          </li>)}
        </ul> : <p>{t('Aucun objet dans cette catégorie.')}</p>}
        {entries.length > versionChangesPageSize && <nav className="version-comparison-filters" aria-label={t('Pages des objets comparés')}>
          <button type="button" className="button button-secondary" aria-disabled={first === 0}
            onClick={() => { if (first > 0) showPage(category, page - 1); }}>{t('Précédent')}</button>
          <span className="field-hint" role="status">{t('{number} à {last} sur {count}', { number: first + 1, last, count: entries.length })}</span>
          <button type="button" className="button button-secondary" aria-disabled={last === entries.length}
            onClick={() => { if (last < entries.length) showPage(category, page + 1); }}>{t('Suivant')}</button>
        </nav>}
      </>}
    </>}
  </section>;
}
