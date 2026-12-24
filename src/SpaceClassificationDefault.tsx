import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react';
import type { ClassificationLabel } from './board-classification';
import { t } from './i18n/text.ts';

type SpaceClassification = {
  version: number;
  catalogVersion: number;
  overrideId: string | null;
  organizationDefaultId: string | null;
  labels: ClassificationLabel[];
};

interface Props {
  path: string;
  request: <T>(path: string, signal?: AbortSignal, method?: string, body?: unknown) => Promise<T>;
  catalogRevision?: number;
}

type Draft = { id: string | null; name: string };
type Save = { expectedVersion: number; catalogVersion: number; labelId: string | null };
type Feedback = { error: boolean; message: string };

const levelIdPattern = /^[a-z0-9_-]{1,64}$/u;

function isVersion(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function readClassification(value: SpaceClassification | undefined) {
  if (!value || !isVersion(value.version) || !isVersion(value.catalogVersion) || !Array.isArray(value.labels)
    || value.labels.some(label => !label || typeof label.id !== 'string' || !label.id || typeof label.name !== 'string')
    || (value.overrideId !== null && (typeof value.overrideId !== 'string' || !levelIdPattern.test(value.overrideId)))
    || (value.organizationDefaultId !== null && !value.labels.some(label => label.id === value.organizationDefaultId))) {
    throw new Error(t('La classification reçue est illisible.'));
  }
  return value;
}

export default function SpaceClassificationDefault({ path, request, catalogRevision = 0 }: Props) {
  const [open, setOpen] = useState(false);
  const [snapshot, setSnapshot] = useState<{ classification: SpaceClassification; revision: number }>();
  const [draft, setDraft] = useState<Draft>();
  const [activity, setActivity] = useState<'read' | 'save' | null>(null);
  const [feedback, setFeedback] = useState<Feedback>();
  const [needsRefresh, setNeedsRefresh] = useState(false);
  const currentRequest = useRef<AbortController | null>(null);
  const latest = useRef({ request, catalogRevision });
  latest.current = { request, catalogRevision };
  const hint = useId();

  const cancelRequest = useCallback(() => {
    const controller = currentRequest.current;
    currentRequest.current = null;
    controller?.abort();
  }, []);

  const load = useCallback(async (save?: Save) => {
    if (currentRequest.current) return;
    const controller = new AbortController();
    const { request: execute, catalogRevision: revision } = latest.current;
    currentRequest.current = controller;
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(8_000)]);
    setActivity(save ? 'save' : 'read');
    setFeedback(undefined);
    try {
      const reply = await execute<{ classification: SpaceClassification }>(path, signal, save ? 'PUT' : 'GET', save);
      if (controller.signal.aborted) return;
      signal.throwIfAborted();
      const classification = readClassification(reply.classification);
      setSnapshot({ classification, revision });
      setDraft(current => save || current?.id === classification.overrideId ? undefined : current);
      setNeedsRefresh(false);
      if (save) setFeedback({ error: false, message: t('Classification par défaut enregistrée.') });
    } catch (error) {
      if (controller.signal.aborted) return;
      const status = typeof error === 'object' && error !== null && 'status' in error ? error.status : undefined;
      if (status === 401 || status === 403 || status === 404) {
        setSnapshot(undefined);
        setDraft(undefined);
        setNeedsRefresh(false);
      } else if (!save || status === 409 || typeof status !== 'number' || status >= 500 || status === 408) {
        setNeedsRefresh(true);
      }
      const message = status === 409 ? t('La classification a changé. Votre choix est conservé. Actualisez avant de l’enregistrer.')
        : error instanceof Error && !(error instanceof TypeError) && !signal.aborted ? error.message
          : t('La classification du salon est momentanément indisponible.');
      setFeedback({ error: true, message });
    } finally {
      if (currentRequest.current === controller) {
        currentRequest.current = null;
        setActivity(null);
      }
    }
  }, [path]);

  useEffect(() => {
    if (!open) return;
    void load();
    return cancelRequest;
  }, [cancelRequest, load, open]);

  const classification = snapshot?.classification;
  const overrideId = classification?.overrideId ?? null;
  const selection = draft ? draft.id : overrideId;
  const organizationDefault = classification?.labels.find(label => label.id === classification?.organizationDefaultId);
  const stale = needsRefresh || (snapshot !== undefined && snapshot.revision !== catalogRevision);
  const unavailableOverride = overrideId !== null && !classification?.labels.some(label => label.id === overrideId);
  const removedSelection = selection !== null && !classification?.labels.some(label => label.id === selection);
  const busy = activity !== null;
  const changed = classification && draft && selection !== classification.overrideId;

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!classification || !changed || stale || busy || removedSelection) return;
    void load({ expectedVersion: classification.version, catalogVersion: classification.catalogVersion, labelId: selection });
  }

  return <details className="workspace-details" onToggle={event => {
    const expanded = event.currentTarget.open;
    if (!expanded) {
      cancelRequest();
      setActivity(null);
    }
    setOpen(expanded);
  }}>
    <summary>{t('Classification par défaut du salon')}</summary>
    {open && <div className="workspace-details-content" aria-busy={busy}>
      {feedback && <p className={feedback.error ? 'workspace-error' : 'workspace-help'} role={feedback.error ? 'alert' : 'status'}>{feedback.message}</p>}
      {activity === 'read' && <p className="workspace-help" role="status">{t('Chargement de la classification…')}</p>}
      {activity === 'save' && <p className="workspace-help" role="status">{t('Enregistrement de la classification…')}</p>}
      {stale && !feedback?.error && <p className="workspace-help" role="status">{t('Actualisez la classification du salon pour reprendre.')}{draft && <>{' '}{t('Votre choix en cours est conservé.')}</>}</p>}
      {classification && <form className="stack-form" onSubmit={save}>
        {classification.labels.length === 0 && <p className="workspace-help">{t('Aucun niveau de classification n’est publié dans l’organisation.')}</p>}
        <label className="classification-default">{t('Niveau par défaut pour les nouveaux tableaux')}<select value={selection ?? ''}
          disabled={busy || stale || (classification.labels.length === 0 && !unavailableOverride)} aria-describedby={hint} onChange={event => {
            const id = event.currentTarget.value || null;
            const label = classification.labels.find(item => item.id === id);
            setDraft(id === classification.overrideId ? undefined : { id, name: label?.name ?? t('Hériter de l’organisation') });
          }}>
          <option value="">{organizationDefault ? t('Hériter de l’organisation ({name})', { name: organizationDefault.name }) : t('Hériter de l’organisation (aucun niveau)')}</option>
          {classification.labels.map(label => <option key={label.id} value={label.id}>{label.name}</option>)}
          {removedSelection && <option value={selection ?? ''} disabled>{draft ? t('{name} (retiré)', { name: draft.name }) : t('Niveau enregistré indisponible')}</option>}
        </select></label>
        <p className="workspace-help" id={hint}>
          {removedSelection && draft ? t('Le niveau choisi a été retiré. Choisissez un niveau publié ou annulez votre choix.')
            : unavailableOverride ? t('Niveau enregistré indisponible. Rétablissez l’héritage ou choisissez un niveau publié.')
              : t('Ce réglage s’applique aux nouveaux tableaux de ce salon.')}
        </p>
        <div className="workspace-actions">
          <button type="submit" className="button button-secondary" disabled={!changed || stale || busy || removedSelection}>{t('Enregistrer')}</button>
          {draft && <button type="button" className="text-button" disabled={busy} onClick={() => setDraft(undefined)}>{t('Annuler le choix')}</button>}
        </div>
      </form>}
      <button type="button" className="text-button" disabled={busy} onClick={() => void load()}>{t('Actualiser')}</button>
    </div>}
  </details>;
}
