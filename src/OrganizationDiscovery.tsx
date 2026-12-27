import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react';
import SettingsBlock from './admin/shared';
import type { ClassificationLabel } from './board-classification';
import type { ObjectType } from './model';
import OrganizationDiscoveryReport from './OrganizationDiscoveryReport';
import OrganizationDiscoverySchedule from './OrganizationDiscoverySchedule';
import { t, tc } from './i18n/text.ts';

interface Props {
  path: string;
  request: <T>(path: string, signal?: AbortSignal, method?: string, body?: unknown) => Promise<T>;
  catalogRevision?: number;
}

type Rule = { id: string; name: string; phrases: string[]; objectTypes: string[]; minimumLabelId?: string };
type Discovery = { version: number; rules: Rule[] };
type PublishedClassification = { version: number; labels: Pick<ClassificationLabel, 'id' | 'name' | 'color'>[] };
type DiscoveryView = { discovery: Discovery; classification?: PublishedClassification };
type Save = { expectedVersion: number; rules: Rule[]; catalogVersion?: number };
type Feedback = { error: boolean; message: string };
type Action = 'load' | 'refresh' | 'catalog' | 'save';

const maximumRules = 100;
const maximumPhrases = 20;
const maximumTotalPhrases = 500;
const textLimit = 80;
const objectLabels = {
  sticky: tc('plusieurs', 'Post-it'), text: t('Textes'), rect: t('Formes'), ellipse: t('Ellipses'), code: t('Blocs de code'),
  document: t('Documents'), chart: t('Graphiques'), frame: t('Zones'), card: t('Cartes'),
  table: t('Grilles'), line: tc('trait', 'Lignes'), arrow: t('Flèches'), connector: t('Connecteurs'),
} satisfies Partial<Record<ObjectType, string>>;
const orderedTypes = Object.entries(objectLabels);

function ruleName(rule: Rule, index: number) {
  return rule.name.trim() || t('Nouvelle règle {number}', { number: index + 1 });
}

function readDiscovery(value: Discovery | undefined) {
  if (!value || !Number.isSafeInteger(value.version) || value.version < 0 || !Array.isArray(value.rules)
    || value.rules.some(rule => !rule || typeof rule.id !== 'string' || typeof rule.name !== 'string'
      || !Array.isArray(rule.phrases) || !rule.phrases.every(phrase => typeof phrase === 'string')
      || !Array.isArray(rule.objectTypes) || !rule.objectTypes.every(type => Object.hasOwn(objectLabels, type))
      || (rule.minimumLabelId !== undefined && typeof rule.minimumLabelId !== 'string'))) {
    throw new Error(t('Les règles reçues sont illisibles.'));
  }
  return value;
}

function DiscoveryRules({ path, request, catalogRevision = 0 }: Props) {
  const [discovery, setDiscovery] = useState<Discovery>();
  const [classification, setClassification] = useState<PublishedClassification>();
  const [draft, setDraft] = useState<Rule[]>();
  const [draftCatalogVersion, setDraftCatalogVersion] = useState<number>();
  const [selectedId, setSelectedId] = useState<string>();
  const [activity, setActivity] = useState<Action | null>('load');
  const [feedback, setFeedback] = useState<Feedback>();
  const [conflict, setConflict] = useState(false);
  const [confirmRefresh, setConfirmRefresh] = useState(false);
  const inflight = useRef<AbortController | null>(null);
  const seenCatalogRevision = useRef(catalogRevision);
  const requestRef = useRef(request);
  requestRef.current = request;
  const nameInput = useRef<HTMLInputElement>(null);
  const addRuleButton = useRef<HTMLButtonElement>(null);
  const saveButton = useRef<HTMLButtonElement>(null);
  const refreshButton = useRef<HTMLButtonElement>(null);
  const cancelRefresh = useRef<HTMLButtonElement>(null);
  const focusRule = useRef(false);
  const focusExpression = useRef(false);
  const restoreRefreshFocus = useRef(false);
  const phrasesHint = useId();
  const typesHint = useId();
  const minimumHint = useId();
  const confirmHint = useId();
  const catalogChangedHint = useId();

  const rules = draft ?? discovery?.rules ?? [];
  const selected = rules.find(rule => rule.id === selectedId) ?? rules[0];
  const publishedLevels = classification?.labels ?? [];
  const minimumLabelId = selected?.minimumLabelId;
  const missingMinimum = minimumLabelId !== undefined && !publishedLevels.some(level => level.id === minimumLabelId);
  const hasMappings = rules.some(rule => rule.minimumLabelId !== undefined);
  const hasMissingMinimum = rules.some(rule => rule.minimumLabelId !== undefined
    && !publishedLevels.some(level => level.id === rule.minimumLabelId));
  const needsCatalogConsent = Boolean(draft && hasMappings && classification && draftCatalogVersion !== classification.version);
  const phraseCount = rules.reduce((count, rule) => count + rule.phrases.length, 0);
  const busy = activity !== null;
  const changeDisabled = busy || confirmRefresh;
  const canAdd = rules.length < maximumRules && phraseCount < maximumTotalPhrases;

  const perform = useCallback(async (action: Action, body?: Save) => {
    if (inflight.current) return;
    const controller = new AbortController();
    inflight.current = controller;
    setActivity(action);
    if (action !== 'catalog') {
      setConfirmRefresh(false);
      setFeedback(undefined);
    }
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(8_000)]);
    try {
      const { discovery: result, classification: levels } = await requestRef.current<DiscoveryView>(path, signal, action === 'save' ? 'PUT' : 'GET', body);
      signal.throwIfAborted();
      const next = readDiscovery(result);
      if (levels !== undefined && (!Number.isSafeInteger(levels.version) || levels.version < 1 || !Array.isArray(levels.labels))) {
        throw new Error(t('Les niveaux publiés reçus sont illisibles.'));
      }
      setClassification(levels);
      if (action === 'catalog') return;
      setDiscovery(next);
      setDraft(undefined);
      setDraftCatalogVersion(undefined);
      setSelectedId(current => next.rules.some(rule => rule.id === current) ? current : next.rules[0]?.id);
      setConflict(false);
      if (action !== 'load') setFeedback({ error: false, message: action === 'save' ? t('Règles enregistrées.') : t('Règles actualisées.') });
    } catch (failure) {
      if (controller.signal.aborted) return;
      const status = typeof failure === 'object' && failure !== null && 'status' in failure ? failure.status : undefined;
      const code = typeof failure === 'object' && failure !== null && 'code' in failure ? failure.code : undefined;
      if (status === 401 || status === 403 || status === 404) {
        setDiscovery(undefined);
        setClassification(undefined);
        setDraft(undefined);
        setDraftCatalogVersion(undefined);
        setSelectedId(undefined);
        setConflict(false);
      } else if (status === 409 && action === 'save') {
        setConflict(true);
      }
      const message = status === 409 && action === 'save'
        ? code === 'discovery_catalog_changed' || code === 'discovery_level_unavailable'
          ? t('Les niveaux publiés ont changé. Vos modifications restent disponibles jusqu’à l’actualisation.')
          : t('Les règles ont changé. Vos modifications restent disponibles jusqu’à l’actualisation.')
        : failure instanceof Error && !(failure instanceof TypeError) && !signal.aborted ? failure.message
          : t('Les règles sont momentanément indisponibles.');
      setFeedback({ error: true, message });
    } finally {
      if (inflight.current === controller) {
        inflight.current = null;
        setActivity(null);
      }
    }
  }, [path]);

  useEffect(() => {
    void perform('load');
    return () => {
      inflight.current?.abort();
      inflight.current = null;
    };
  }, [perform]);

  useEffect(() => {
    if (busy || confirmRefresh || seenCatalogRevision.current === catalogRevision) return;
    seenCatalogRevision.current = catalogRevision;
    void perform('catalog');
  }, [busy, catalogRevision, confirmRefresh, perform]);

  useEffect(() => {
    if (confirmRefresh) cancelRefresh.current?.focus();
    else if (!busy && restoreRefreshFocus.current) {
      restoreRefreshFocus.current = false;
      refreshButton.current?.focus();
    }
  }, [busy, confirmRefresh]);

  useEffect(() => {
    if (!focusRule.current) return;
    focusRule.current = false;
    (nameInput.current ?? addRuleButton.current)?.focus();
  }, [selectedId]);

  function editRules(next: Rule[]) {
    if (!draft || !hasMappings) setDraftCatalogVersion(classification?.version);
    setDraft(next);
  }

  function changeRule(patch: Partial<Omit<Rule, 'id'>>) {
    if (!selected || changeDisabled) return;
    editRules(rules.map(rule => rule.id === selected.id ? { ...rule, ...patch } : rule));
  }

  function addRule() {
    if (!canAdd || changeDisabled) return;
    const id = crypto.randomUUID();
    editRules([...rules, { id, name: '', phrases: [''], objectTypes: [] }]);
    focusRule.current = true;
    setSelectedId(id);
  }

  function removeRule() {
    if (!selected || changeDisabled) return;
    const index = rules.findIndex(rule => rule.id === selected.id);
    const next = rules.filter(rule => rule.id !== selected.id);
    editRules(next);
    focusRule.current = true;
    setSelectedId(next[Math.min(index, next.length - 1)]?.id);
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!discovery || !draft || conflict || changeDisabled || hasMissingMinimum || needsCatalogConsent) return;
    const prepared = draft.map(({ minimumLabelId, ...rule }) => ({
      ...rule, name: rule.name.normalize('NFC').trim(), phrases: rule.phrases.map(phrase => phrase.normalize('NFC').trim()),
      ...(minimumLabelId && { minimumLabelId }),
    }));
    const incomplete = prepared.find(rule => !rule.name || !rule.phrases.length || rule.phrases.some(phrase => !phrase));
    if (incomplete) {
      setFeedback({ error: true, message: t('Renseignez le nom de chaque règle et chacune de ses expressions.') });
      if (selected?.id === incomplete.id) nameInput.current?.focus();
      else { focusRule.current = true; setSelectedId(incomplete.id); }
      return;
    }
    void perform('save', { expectedVersion: discovery.version, rules: prepared, ...(hasMappings && { catalogVersion: draftCatalogVersion }) });
  }

  const cancel = () => setConfirmRefresh(false);

  return <div className="workspace-details-content" aria-busy={busy}>
    {feedback && <p className={feedback.error ? 'workspace-error' : 'workspace-help'} role={feedback.error ? 'alert' : 'status'}>{feedback.message}</p>}
    {activity && <p className="workspace-help" role="status">{activity === 'save' ? t('Enregistrement des règles…') : t('Chargement des règles…')}</p>}
    {discovery && <form className="stack-form" noValidate onSubmit={save}>
      <div className="workspace-actions">
        {rules.length ? <label>{t('Règle à modifier')}<select value={selected?.id ?? ''} disabled={changeDisabled}
          onChange={event => setSelectedId(event.currentTarget.value)}>
          {rules.map((rule, index) => <option key={rule.id} value={rule.id}>{ruleName(rule, index)}</option>)}
        </select></label> : <p className="workspace-help">{t('Aucune règle définie.')}</p>}
        <button ref={addRuleButton} className="button button-secondary" type="button" disabled={changeDisabled || !canAdd} onClick={addRule}>{t('Ajouter une règle')}</button>
      </div>
      {selected && <div className="workspace-details-content" role="group" aria-label={t('Modifier la règle')}>
        <label>{t('Nom de la règle')}<input ref={nameInput} value={selected.name} required maxLength={textLimit} disabled={changeDisabled}
          onChange={event => changeRule({ name: event.currentTarget.value })}/></label>
        <label>{t('Niveau minimal conseillé')}<select value={minimumLabelId ?? ''} aria-describedby={minimumHint}
          disabled={changeDisabled || (!publishedLevels.length && !missingMinimum)}
          onChange={event => changeRule({ minimumLabelId: event.currentTarget.value || undefined })}>
          <option value="">{t('Aucun niveau conseillé')}</option>
          {publishedLevels.map(level => <option key={level.id} value={level.id}>{level.name}</option>)}
          {missingMinimum && <option value={minimumLabelId} disabled>{t('Niveau indisponible')}</option>}
        </select></label>
        <p id={minimumHint} className="workspace-help">{missingMinimum ? t('Choisissez un niveau publié ou retirez cette association.')
          : publishedLevels.length ? t('Une correspondance pourra conseiller ce niveau lors de l’analyse du tableau.')
            : t('Publiez un catalogue pour associer un niveau à cette règle.')}</p>
        <div className="workspace-details-content" role="group" aria-label={t('Expressions')} aria-describedby={phrasesHint}>
          <p id={phrasesHint} className="workspace-help">{t('Saisissez des mots séparés par un espace, une apostrophe ou un trait d’union.')}</p>
          {selected.phrases.map((phrase, index) => <div className="workspace-actions" key={index}>
            <label>{t('Expression {number}', { number: index + 1 })}<input value={phrase} required maxLength={textLimit} disabled={changeDisabled}
              ref={index === selected.phrases.length - 1 ? element => {
                if (!element || !focusExpression.current) return;
                focusExpression.current = false;
                element.focus();
              } : undefined}
              onChange={event => changeRule({ phrases: selected.phrases.map((value, at) => at === index ? event.currentTarget.value : value) })}/></label>
            <button className="text-button workspace-remove" type="button" disabled={changeDisabled}
              aria-label={t('Retirer l’expression {number}', { number: index + 1 })}
              onClick={() => changeRule({ phrases: selected.phrases.filter((_, at) => at !== index) })}>{t('Retirer')}</button>
          </div>)}
          <button className="button button-secondary" type="button"
            disabled={changeDisabled || selected.phrases.length >= maximumPhrases || phraseCount >= maximumTotalPhrases}
            onClick={() => { focusExpression.current = true; changeRule({ phrases: [...selected.phrases, ''] }); }}>{t('Ajouter une expression')}</button>
        </div>
        <div role="group" aria-label={t('Types d’objets')} aria-describedby={typesHint}>
          <p id={typesHint} className="workspace-help">{t('Sans sélection, la règle s’applique à tous les types suivants.')}</p>
          <div className="workspace-actions">
            {orderedTypes.map(([type, label]) => <label key={type} style={{ display: 'flex', alignItems: 'center' }}>
              <input type="checkbox" style={{ width: 'auto', minHeight: 'auto' }} checked={selected.objectTypes.includes(type)} disabled={changeDisabled}
                onChange={event => {
                  const selectedTypes = new Set(selected.objectTypes);
                  if (event.currentTarget.checked) selectedTypes.add(type); else selectedTypes.delete(type);
                  changeRule({ objectTypes: orderedTypes.map(([id]) => id).filter(id => selectedTypes.has(id)) });
                }}/>{label}
            </label>)}
          </div>
        </div>
        <button className="text-button workspace-remove" type="button" disabled={changeDisabled} onClick={removeRule}>{t('Supprimer la règle')}</button>
      </div>}
      {rules.length >= maximumRules && <p className="workspace-help">{t('L’organisation a atteint la limite de 100 règles.')}</p>}
      {phraseCount >= maximumTotalPhrases && <p className="workspace-help">{t('L’organisation a atteint la limite de 500 expressions.')}</p>}
      {hasMissingMinimum && <p className="workspace-help">{t('Mettez à jour les associations aux niveaux indisponibles avant d’enregistrer.')}</p>}
      {needsCatalogConsent && !conflict && <div className="workspace-actions">
        <p id={catalogChangedHint} className="workspace-help" role="status">{t('Le catalogue publié a changé. Vérifiez les niveaux associés avant d’enregistrer.')}</p>
        <button className="button button-secondary" type="button" disabled={changeDisabled || hasMissingMinimum}
          aria-describedby={catalogChangedHint} onClick={() => {
            setDraftCatalogVersion(classification?.version);
            requestAnimationFrame(() => saveButton.current?.focus());
          }}>{t('Confirmer les niveaux publiés')}</button>
      </div>}
      <div className="workspace-actions">
        <button ref={saveButton} className="button button-primary" type="submit"
          disabled={!draft || conflict || changeDisabled || hasMissingMinimum || needsCatalogConsent}>{t('Enregistrer les règles')}</button>
      </div>
    </form>}
    <button ref={refreshButton} className="text-button" type="button" disabled={changeDisabled}
      onClick={() => {
        if (draft) { restoreRefreshFocus.current = true; setConfirmRefresh(true); } else void perform('refresh');
      }}>{t('Actualiser les règles')}</button>
    {confirmRefresh && <div className="workspace-confirmation" role="group" aria-label={t('Recharger les règles')} aria-describedby={confirmHint}
      onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); cancel(); } }}>
      <p id={confirmHint}>{t('L’actualisation remplacera vos modifications locales par les règles enregistrées.')}</p>
      <div className="workspace-actions">
        <button ref={cancelRefresh} className="button button-secondary" type="button" onClick={cancel}>{t('Annuler')}</button>
        <button className="button button-primary" type="button" onClick={() => void perform('refresh')}>{t('Recharger les règles')}</button>
      </div>
    </div>}
  </div>;
}

/** `open` dit si la rubrique est affichée : le rapport ne reste pas chargé derrière une autre. */
export default function OrganizationDiscovery({ open, ...props }: Props & { open: boolean }) {
  return <SettingsBlock title={t('Détection des informations')} className="organization-discovery">
    <DiscoveryRules key={props.path} {...props}/>
    <OrganizationDiscoverySchedule path={`${props.path}/schedule`} request={props.request}/>
    {open && <OrganizationDiscoveryReport path={`${props.path}/report`} request={props.request}/>}
  </SettingsBlock>;
}
