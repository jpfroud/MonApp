import { useCallback, useEffect, useId, useRef, useState, type FormEvent, type MouseEvent } from 'react';
import SettingsBlock from './admin/shared';
import { classificationColors, contradictedOrder, initialClassificationCatalog, type ClassificationCatalog, type ClassificationImpact,
  type ClassificationImpactChange, type ClassificationLabel, type ClassificationState } from './board-classification';
import './organization-classification.css';
import { plural, t, tc } from './i18n/text.ts';

interface Props {
  path: string;
  request: <T>(path: string, signal?: AbortSignal, method?: string, body?: unknown) => Promise<T>;
  onPublished?: () => void;
}

type Action = 'load' | 'refresh' | 'save' | 'publish' | 'discard';
type ImpactReview = { result: ClassificationImpact } | { error: string };
type Confirmation = 'refresh' | 'publish' | 'discard' | 'reset';
type Feedback = { kind: 'status' | 'error'; message: string };

const levelLimit = 30;
const colorNames: Record<ClassificationLabel['color'], string> = {
  neutral: t('Gris'), teal: t('Turquoise'), blue: t('Bleu'), amber: t('Ambre'), violet: t('Violet'), red: t('Rouge'),
};
const success = {
  refresh: t('Catalogue actualisé.'), save: t('Brouillon enregistré.'), publish: t('Catalogue publié.'), discard: t('Brouillon écarté.'),
};
const confirmations: Record<Confirmation, { description: string; button: string }> = {
  refresh: { description: t('L’actualisation remplacera vos modifications locales par le catalogue actuel.'), button: t('Recharger le catalogue') },
  publish: { description: t('Publier ce brouillon met à jour les niveaux proposés dans l’organisation.'), button: t('Confirmer la publication') },
  discard: { description: t('Écarter ce brouillon ramène l’éditeur au catalogue en vigueur.'), button: t('Confirmer l’abandon') },
  reset: { description: t('Vos modifications locales seront abandonnées.'), button: t('Abandonner les modifications') },
};
const impactLabels: Record<Exclude<ClassificationImpactChange, 'replication'>, string> = {
  added: tc('niveau', 'Ajout'), removed: tc('niveau', 'Retrait'), name: t('Nom'), description: t('Description'), color: t('Couleur'), guide: t('Guide'),
  rank: t('Sensibilité'), orphaned: t('Niveau enregistré indisponible'),
};

function ImpactSummary({ impact }: { impact: ClassificationImpact }) {
  const usesRules = impact.rows.some(row => row.counts.rules);
  return <div className="classification-impact">
    {impact.defaultChange && <p><strong>{t('Défaut des nouveaux tableaux')}</strong>{' '}
      {impact.defaultChange.previous?.name ?? t('Aucun')} → {impact.defaultChange.next?.name ?? t('Aucun')}</p>}
    {impact.rows.length > 0 && <div className="classification-impact-scroll" tabIndex={0} role="region" aria-label={t('Niveaux affectés')}>
      <table aria-label={t('Impact par niveau')}>
        <thead><tr><th scope="col">{t('Niveau')}</th><th scope="col">{t('Tableaux actifs')}</th><th scope="col">{t('Récupérables')}</th><th scope="col">{t('Défauts de salon')}</th>
          {usesRules && <th scope="col">{t('Règles de détection')}</th>}</tr></thead>
        <tbody>{impact.rows.map(row => <tr key={row.id}>
          <th scope="row">
            <span>{row.previous && row.next && row.previous.name !== row.next.name
              ? `${row.previous.name} → ${row.next.name}` : row.next?.name ?? row.previous?.name ?? row.id}</span>
            <small>{row.changes.map(change => change === 'replication'
              ? (row.next?.restrictReplication ? t('Réplication restreinte') : t('Restriction de réplication levée'))
              : impactLabels[change]).join(' · ')}</small>
            {row.previous && row.next && row.previous.rank !== row.next.rank && <small>{t('Rang {before} → {after}', { before: row.previous.rank, after: row.next.rank })}</small>}
            {row.blocked && <small className="workspace-error">{t('Niveau encore utilisé')}</small>}
          </th>
          <td>{row.counts.active}</td><td>{row.counts.recoverable}</td><td>{row.counts.spaces}</td>
          {usesRules && <td>{row.counts.rules ?? 0}</td>}
        </tr>)}</tbody>
      </table>
    </div>}
    {!!impact.closed && (impact.rows.length > 0) && <p className="workspace-help">{plural(impact.closed, 'Un tableau que vous n’ouvrez pas n’est pas compté. S’il porte un niveau retiré, il passe au suivant.', '{count} tableaux que vous n’ouvrez pas ne sont pas comptés. Ceux qui portent un niveau retiré passent au suivant.', { count: impact.closed })}</p>}
    {impact.unprotected && <p className="workspace-error">{t('Gardez au moins un niveau qui interdit la copie : des tableaux que vous n’ouvrez pas peuvent en dépendre. Pour s’en passer, le propriétaire de l’espace lève d’abord la restriction, publie, puis retire le niveau.')}</p>}
    {impact.rows.some(row => row.blocked) && <p className="workspace-error">{usesRules ? t('Réaffectez les tableaux, les défauts de salon ou les règles de détection concernés avant de publier.')
      : t('Réaffectez les tableaux et les défauts de salon concernés avant de publier.')}</p>}
    {!impact.rows.length && !impact.defaultChange && <p className="workspace-help">{t('Le brouillon et le catalogue publié ont les mêmes niveaux et le même défaut.')}</p>}
  </div>;
}

function editableCatalog(state: ClassificationState) {
  return state.draft ?? state.published ?? initialClassificationCatalog;
}

function displayName(label: ClassificationLabel, index: number) {
  return label.name.trim() || t('Nouveau niveau {number}', { number: index + 1 });
}

function errorDetails(error: unknown) {
  const status = error !== null && typeof error === 'object' && 'status' in error ? error.status : undefined;
  const code = error !== null && typeof error === 'object' && 'code' in error ? error.code : undefined;
  const message = error instanceof Error && !(error instanceof TypeError) && error.name !== 'TimeoutError'
    ? error.message : t('Le catalogue est momentanément indisponible.');
  return { status, code, message };
}

function ClassificationContents({ path, request, onPublished }: Props) {
  const [state, setState] = useState<ClassificationState | null>(null);
  const [catalog, setCatalog] = useState<ClassificationCatalog | null>(null);
  const [selectedId, setSelectedId] = useState<string>();
  const [activity, setActivity] = useState<Action | null>('load');
  const [feedback, setFeedback] = useState<Feedback>();
  const [conflict, setConflict] = useState(false);
  const [confirmation, setConfirmation] = useState<Confirmation>();
  const [impactReview, setImpactReview] = useState<ImpactReview>();
  const [impactAttempt, setImpactAttempt] = useState(0);
  const currentRequest = useRef<AbortController | null>(null);
  const requestRef = useRef(request);
  requestRef.current = request;
  const onPublishedRef = useRef(onPublished);
  onPublishedRef.current = onPublished;
  const nameInput = useRef<HTMLInputElement>(null);
  const focusName = useRef(false);
  const confirmationTrigger = useRef<HTMLButtonElement>(null);
  const cancelConfirmationButton = useRef<HTMLButtonElement>(null);
  const refreshButton = useRef<HTMLButtonElement>(null);
  const restoreConfirmationFocus = useRef(false);
  const editorHeading = useId();
  const orderHint = useId();
  const confirmationDescription = useId();
  const guidelineHint = useId();
  const replicationHint = useId();

  const perform = useCallback(async (action: Action, version?: number, edited?: ClassificationCatalog) => {
    if (currentRequest.current) return;
    const controller = new AbortController();
    currentRequest.current = controller;
    setActivity(action);
    setFeedback(undefined);
    setConfirmation(undefined);
    const read = action === 'load' || action === 'refresh';
    const endpoint = action === 'publish' ? `${path}/publish` : action === 'discard' ? `${path}/draft` : path;
    const method = action === 'save' ? 'PUT' : action === 'publish' ? 'POST' : action === 'discard' ? 'DELETE' : 'GET';
    const body = read ? undefined : { expectedVersion: version, ...(action === 'save' && { catalog: edited }) };
    try {
      const { state: next } = await requestRef.current<{ state: ClassificationState }>(endpoint, controller.signal, method, body);
      if (controller.signal.aborted) return;
      if (!next || !Number.isSafeInteger(next.version) || !Number.isSafeInteger(next.publishedVersion)) {
        throw new Error(t('Le catalogue reçu est illisible.'));
      }
      const nextCatalog = structuredClone(editableCatalog(next));
      setState(next);
      setCatalog(nextCatalog);
      setSelectedId(existing => nextCatalog.labels.some(label => label.id === existing) ? existing : nextCatalog.labels[0]?.id);
      setConflict(false);
      if (action === 'publish') onPublishedRef.current?.();
      if (action !== 'load') setFeedback({ kind: 'status', message: success[action] });
    } catch (error) {
      if (controller.signal.aborted) return;
      const { status, code, message } = errorDetails(error);
      if (status === 401 || status === 403 || status === 404) {
        setState(null);
        setCatalog(null);
        setSelectedId(undefined);
        setConflict(false);
      } else if (!read && (code === 'classification_catalog_changed' || code === 'classification_changed' || (status === 409 && !code))) {
        setConflict(true);
      }
      setFeedback({ kind: 'error', message });
    } finally {
      if (currentRequest.current === controller) {
        currentRequest.current = null;
        setActivity(null);
      }
    }
  }, [path]);

  useEffect(() => {
    void perform('load');
    return () => {
      currentRequest.current?.abort();
      currentRequest.current = null;
    };
  }, [perform]);

  const version = state?.version;
  useEffect(() => {
    if (confirmation !== 'publish' || version === undefined) return;
    const controller = new AbortController();
    setImpactReview(undefined);
    void requestRef.current<{ impact: ClassificationImpact }>(
      `${path}/impact?version=${version}`, controller.signal,
    ).then(({ impact }) => {
      if (controller.signal.aborted) return;
      if (impact?.version !== version || !Array.isArray(impact.rows) || typeof impact.blocked !== 'boolean') {
        throw new Error(t('L’aperçu de classification reçu est illisible.'));
      }
      setImpactReview({ result: impact });
    }).catch(error => {
      if (controller.signal.aborted) return;
      const { status, code, message } = errorDetails(error);
      if (status === 401 || status === 403 || status === 404) {
        setState(null);
        setCatalog(null);
        setSelectedId(undefined);
        setConflict(false);
      } else if (code === 'classification_catalog_changed') setConflict(true);
      setImpactReview({ error: message });
    });
    return () => controller.abort();
  }, [confirmation, impactAttempt, path, version]);

  useEffect(() => {
    if (confirmation) {
      cancelConfirmationButton.current?.focus();
    } else if (!activity && restoreConfirmationFocus.current) {
      restoreConfirmationFocus.current = false;
      const trigger = confirmationTrigger.current;
      if (trigger?.isConnected && !trigger.disabled) trigger.focus();
      else refreshButton.current?.focus();
    }
  }, [activity, confirmation]);

  useEffect(() => {
    if (focusName.current && nameInput.current) {
      focusName.current = false;
      nameInput.current.focus();
    }
  }, [selectedId]);

  const selected = catalog?.labels.find(label => label.id === selectedId) ?? catalog?.labels[0];
  const dirty = !!(state && catalog && JSON.stringify(catalog) !== JSON.stringify(editableCatalog(state)));
  const busy = activity !== null;
  const editingDisabled = busy || !!confirmation;
  const canSave = !!(state && catalog && !editingDisabled && !conflict && (dirty || (!state.draft && !state.published)));
  const currentLabel = state?.published?.labels.find(label => label.id === state.published?.defaultId);
  const currentImpact = impactReview && 'result' in impactReview && impactReview.result.version === version ? impactReview.result : undefined;
  const canConfirmPublication = !!(currentImpact?.hasDraft && !currentImpact.blocked);

  function editLabel(patch: Partial<Omit<ClassificationLabel, 'id'>>) {
    if (!catalog || !selected || editingDisabled) return;
    setCatalog({ ...catalog, labels: catalog.labels.map(label => label.id === selected.id ? { ...label, ...patch } : label) });
  }

  function addLevel() {
    if (!catalog || editingDisabled || catalog.labels.length >= levelLimit) return;
    const id = `level-${crypto.randomUUID().replaceAll('-', '').slice(0, 24)}`;
    setCatalog({ ...catalog, labels: [...catalog.labels, { id, name: '', description: '', color: 'neutral', guidelineUrl: null }] });
    focusName.current = true;
    setSelectedId(id);
  }

  function removeLevel() {
    if (!catalog || !selected || editingDisabled || catalog.labels.length <= 1) return;
    const index = catalog.labels.findIndex(label => label.id === selected.id);
    const labels = catalog.labels.filter(label => label.id !== selected.id);
    setCatalog({ labels, defaultId: catalog.defaultId === selected.id ? null : catalog.defaultId });
    focusName.current = true;
    setSelectedId(labels[Math.min(index, labels.length - 1)].id);
  }

  function moveLevel(index: number, direction: -1 | 1) {
    if (!catalog || editingDisabled) return;
    const destination = index + direction;
    if (destination < 0 || destination >= catalog.labels.length) return;
    const labels = [...catalog.labels];
    [labels[index], labels[destination]] = [labels[destination], labels[index]];
    setCatalog({ ...catalog, labels });
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!state || !catalog || !canSave) return;
    const labels = catalog.labels.map(label => ({ ...label, name: label.name.trim(), guidelineUrl: label.guidelineUrl?.trim() || null }));
    const empty = labels.find(label => !label.name);
    if (empty) {
      setFeedback({ kind: 'error', message: t('Donnez un nom à chaque niveau avant d’enregistrer.') });
      if (selected?.id === empty.id) nameInput.current?.focus();
      else { focusName.current = true; setSelectedId(empty.id); }
      return;
    }
    void perform('save', state.version, { ...catalog, labels });
  }

  function ask(action: Confirmation, event: MouseEvent<HTMLButtonElement>) {
    if (busy) return;
    confirmationTrigger.current = event.currentTarget;
    restoreConfirmationFocus.current = true;
    if (action === 'publish') setImpactReview(undefined);
    setConfirmation(action);
  }

  function cancelConfirmation() {
    setConfirmation(undefined);
  }

  function recalculateImpact() {
    setImpactReview(undefined);
    setImpactAttempt(attempt => attempt + 1);
  }

  function confirmAction() {
    if (!confirmation || !state || busy) return;
    if (confirmation === 'publish' && !canConfirmPublication) return;
    if (confirmation === 'reset') {
      const restored = structuredClone(editableCatalog(state));
      setCatalog(restored);
      setSelectedId(existing => restored.labels.some(label => label.id === existing) ? existing : restored.labels[0]?.id);
      setFeedback({ kind: 'status', message: t('Modifications locales abandonnées.') });
      setConfirmation(undefined);
    } else void perform(confirmation, state.version);
  }

  const contradicted = catalog && contradictedOrder(catalog.labels, label => label.restrictReplication === true);
  const orderDoubt = catalog && contradicted && { open: displayName(contradicted.open, catalog.labels.indexOf(contradicted.open)), strict: displayName(contradicted.strict, catalog.labels.indexOf(contradicted.strict)) };

  return <div className="workspace-details-content classification-content" aria-busy={busy}>
    {feedback && <p className={feedback.kind === 'error' ? 'workspace-error' : 'workspace-help'} role={feedback.kind === 'error' ? 'alert' : 'status'}>{feedback.message}</p>}
    {conflict && <p className="workspace-help">{t('Vos modifications restent dans cet onglet. Actualisez le catalogue avant de reprendre.')}</p>}
    {activity === 'load' && <p className="workspace-help" role="status">{t('Chargement de la classification…')}</p>}
    {state && catalog && selected && <>
      <p className="workspace-help">{state.published ? [t('Catalogue en vigueur'), plural(state.published.labels.length, '1 niveau', '{count} niveaux', { count: state.published.labels.length }),
        currentLabel ? t('Défaut {name}', { name: currentLabel.name }) : t('Aucun niveau par défaut')].join(' · ') : t('Aucun catalogue publié.')}</p>
      {state.draft && feedback?.message !== success.save && <p className="classification-draft-state">{t('Brouillon enregistré')}</p>}
      <form className="classification-form" noValidate onSubmit={save}>
        <div className="classification-workbench">
          <div className="classification-levels">
            <p className="workspace-help" id={orderHint}>{t('Classez les niveaux du moins au plus sensible.')}</p>
            {orderDoubt && <p className="workspace-error" role="note">{t('« {open} » est plus sensible que « {strict} », mais permet la copie que « {strict} » interdit. Vérifiez l’ordre ou la restriction.', orderDoubt)}</p>}
            <ol className="classification-level-list" aria-label={t('Ordre des niveaux')} aria-describedby={orderHint}>
              {catalog.labels.map((label, index) => {
                const name = displayName(label, index);
                return <li key={label.id}>
                  <div className="classification-level-row">
                    <button type="button" className="classification-level" aria-pressed={label.id === selected.id} disabled={editingDisabled}
                      onClick={() => setSelectedId(label.id)}>
                      <span className="classification-swatch" data-color={label.color} aria-hidden="true"/>
                      <span>{name}</span>{catalog.defaultId === label.id && <small>{t('Par défaut')}</small>}
                    </button>
                    <button className="button button-secondary classification-reorder" type="button" disabled={editingDisabled}
                      aria-disabled={index === 0 || editingDisabled} aria-label={t('Monter {name}', { name })} onClick={() => moveLevel(index, -1)}>↑</button>
                    <button className="button button-secondary classification-reorder" type="button" disabled={editingDisabled}
                      aria-disabled={index === catalog.labels.length - 1 || editingDisabled} aria-label={t('Descendre {name}', { name })} onClick={() => moveLevel(index, 1)}>↓</button>
                  </div>
                </li>;
              })}
            </ol>
            <button type="button" className="button button-secondary" disabled={editingDisabled || catalog.labels.length >= levelLimit} onClick={addLevel}>{t('Ajouter un niveau')}</button>
            {catalog.labels.length >= levelLimit && <small className="workspace-help">{t('Le catalogue a atteint 30 niveaux.')}</small>}
          </div>
          <div className="classification-level-editor" role="group" aria-labelledby={editorHeading}>
            <h3 id={editorHeading}>{t('Modifier le niveau')}</h3>
            <label>{t('Nom du niveau')}<input ref={nameInput} required maxLength={48} value={selected.name} disabled={editingDisabled} onChange={event => editLabel({ name: event.target.value })}/></label>
            <label>{t('Description du niveau')}<textarea rows={3} maxLength={240} value={selected.description} disabled={editingDisabled} onChange={event => editLabel({ description: event.target.value })}/></label>
            <label>{t('Couleur du niveau')}<select value={selected.color} disabled={editingDisabled} onChange={event => editLabel({ color: event.target.value as ClassificationLabel['color'] })}>
              {classificationColors.map(color => <option key={color} value={color}>{colorNames[color]}</option>)}
            </select></label>
            <label>{t('Lien du guide')}<input type="url" inputMode="url" maxLength={2048} aria-describedby={guidelineHint} placeholder="https://"
              value={selected.guidelineUrl ?? ''} disabled={editingDisabled} onChange={event => editLabel({ guidelineUrl: event.target.value || null })}/></label>
            <small id={guidelineHint} className="workspace-help">{t('Facultatif, avec une adresse HTTPS.')}</small>
            <div>
              <label style={{ display: 'flex', alignItems: 'center' }}>
                <input type="checkbox" style={{ inlineSize: 'auto', minBlockSize: 'auto' }} aria-describedby={replicationHint}
                  checked={selected.restrictReplication === true} disabled={editingDisabled}
                  onChange={event => editLabel({ restrictReplication: event.currentTarget.checked ? true : undefined })}/>
                {t('Restreindre la réplication')}
              </label>
              <small id={replicationHint} className="workspace-help">{t('Sur les tableaux de ce niveau, le propriétaire conserve la copie du contenu, les exports, la capture d’écran dans Canevif et l’accès aux pièces jointes.')}</small>
            </div>
            <button type="button" className="text-button workspace-remove" disabled={editingDisabled || catalog.labels.length <= 1} onClick={removeLevel}>{t('Supprimer ce niveau')}</button>
          </div>
        </div>
        <label className="classification-default">{t('Niveau par défaut')}<select value={catalog.defaultId ?? ''} disabled={editingDisabled}
          onChange={event => setCatalog({ ...catalog, defaultId: event.target.value || null })}>
          <option value="">{t('Aucun niveau par défaut')}</option>
          {catalog.labels.map((label, index) => <option key={label.id} value={label.id}>{displayName(label, index)}</option>)}
        </select></label>
        {dirty && state.draft && !conflict && <p className="workspace-help">{t('Enregistrez les modifications avant de publier.')}</p>}
        <div className="workspace-actions classification-actions">
          <button type="submit" className="button button-secondary" disabled={!canSave}>{t('Enregistrer le brouillon')}</button>
          <button type="button" className="button button-primary" disabled={!state.draft || dirty || editingDisabled || conflict} onClick={event => ask('publish', event)}>{t('Publier le catalogue')}</button>
          {state.draft ? <button type="button" className="text-button workspace-remove" disabled={editingDisabled || conflict} onClick={event => ask('discard', event)}>{t('Écarter le brouillon')}</button>
            : dirty && <button type="button" className="text-button" disabled={editingDisabled} onClick={event => ask('reset', event)}>{t('Annuler les modifications')}</button>}
        </div>
      </form>
    </>}
    {activity && activity !== 'load' && <p className="workspace-help" role="status">{activity === 'refresh' ? t('Actualisation du catalogue…') : t('Mise à jour du catalogue…')}</p>}
    <button ref={refreshButton} type="button" className="text-button classification-refresh" disabled={editingDisabled} onClick={event => {
      if (dirty) ask('refresh', event); else void perform('refresh');
    }}>{t('Actualiser le catalogue')}</button>
    {confirmation && <div className="workspace-confirmation" role="group" aria-label={confirmations[confirmation].button} aria-describedby={confirmationDescription}
      onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); cancelConfirmation(); } }}>
      <p id={confirmationDescription}>{confirmations[confirmation].description}</p>
      {confirmation === 'publish' && (currentImpact
        ? <><ImpactSummary impact={currentImpact}/>
          {currentImpact.blocked && <button className="text-button" type="button" onClick={recalculateImpact}>{t('Recalculer l’impact')}</button>}</>
        : impactReview && 'error' in impactReview
          ? <div><p className="workspace-error" role="alert">{impactReview.error}</p>
            {!!state && !conflict && <button className="text-button" type="button" onClick={recalculateImpact}>{t('Recalculer l’impact')}</button>}</div>
          : <p className="workspace-help" role="status">{t('Calcul de l’impact de la publication…')}</p>)}
      <div className="workspace-actions">
        <button ref={cancelConfirmationButton} type="button" className="button button-secondary" onClick={cancelConfirmation}>{t('Annuler')}</button>
        <button type="button" className="button button-primary" disabled={confirmation === 'publish' && !canConfirmPublication}
          onClick={confirmAction}>{confirmations[confirmation].button}</button>
      </div>
    </div>}
  </div>;
}

export default function OrganizationClassification(props: Props) {
  return <SettingsBlock title={t('Classification des tableaux')} className="organization-classification">
    <ClassificationContents key={props.path} {...props}/>
  </SettingsBlock>;
}
