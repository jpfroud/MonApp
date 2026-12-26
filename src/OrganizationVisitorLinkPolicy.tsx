import { useCallback, useEffect, useRef, useState } from 'react';
import SettingsBlock from './admin/shared';
import { t } from './i18n/text.ts';

type Mode = 'closed' | 'read' | 'contribute';
type Policy = {
  mode: Mode;
  version: number;
  available: boolean;
  contributionAvailable: boolean;
  allowedLabelIds: string[];
  labels: { id: string; name: string }[];
  /** Un espace qui n’a publié aucun niveau : ses tableaux peuvent s’ouvrir sans classification. Absent d’un serveur plus ancien. */
  unclassified?: boolean;
  unclassifiedAvailable?: boolean;
  closedByApplication?: true;
};
type Update = { mode: Mode; expectedVersion: number; allowedLabelIds: string[]; unclassified?: boolean };
type Props = {
  path: string;
  open: boolean;
  request: <T>(path: string, signal?: AbortSignal, method?: string, body?: unknown) => Promise<T>;
};

const unavailablePolicy = t('La politique de partage par lien est indisponible.');
const changedPolicy = t('La politique a changé. Vérifiez les réglages actualisés avant d’enregistrer de nouveau.');

function isMode(value: unknown): value is Mode {
  return value === 'closed' || value === 'read' || value === 'contribute';
}

function policyInput(value: unknown): Policy {
  const policy = value as Partial<Policy> | null | undefined;
  if (!policy || !isMode(policy.mode) || typeof policy.version !== 'number'
    || !Number.isSafeInteger(policy.version) || policy.version < 0
    || typeof policy.available !== 'boolean' || typeof policy.contributionAvailable !== 'boolean'
    || !Array.isArray(policy.allowedLabelIds) || !policy.allowedLabelIds.every(id => typeof id === 'string' && id.length > 0)
    || new Set(policy.allowedLabelIds).size !== policy.allowedLabelIds.length
    || !Array.isArray(policy.labels) || !policy.labels.every(label => label && typeof label.id === 'string'
      && label.id.length > 0 && typeof label.name === 'string' && label.name.length > 0)
    || new Set(policy.labels.map(label => label.id)).size !== policy.labels.length) {
    throw new Error(unavailablePolicy);
  }
  return policy as Policy;
}

export default function OrganizationVisitorLinkPolicy({ path, open, request }: Props) {
  const pending = useRef<AbortController | null>(null);
  const [policy, setPolicy] = useState<Policy>();
  const [mode, setMode] = useState<Mode>('closed');
  const [allowedLabelIds, setAllowedLabelIds] = useState<string[]>([]);
  const [unclassified, setUnclassified] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  const [notice, setNotice] = useState('');
  /** Version du réglage quand une saisie attend d’être enregistrée. */
  const draftVersion = useRef<number | undefined>(undefined);

  useEffect(() => () => {
    pending.current?.abort();
    pending.current = null;
  }, []);

  const submit = useCallback(async (update?: Update) => {
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setFailure('');
    setNotice('');
    try {
      let conflictNotice = '';
      let received;
      try {
        received = await request<{ policy?: unknown }>(path, controller.signal, update ? 'PUT' : 'GET', update);
      } catch (error) {
        if (!update || controller.signal.aborted || !(error instanceof Error && 'status' in error && error.status === 409)) throw error;
        const code = 'code' in error ? error.code : undefined;
        conflictNotice = code === 'visitor_link_policy_changed' ? changedPolicy
          : code === 'visitor_link_policy_classification_unavailable' ? t('Les classifications admissibles ont changé. Vérifiez votre sélection.')
          : t('Cette ouverture est indisponible. Vérifiez les réglages actualisés.');
        received = await request<{ policy?: unknown }>(path, controller.signal);
      }
      if (controller.signal.aborted) return;
      const next = policyInput(received?.policy);
      const draft = update ? undefined : draftVersion.current;
      setPolicy(next);
      // Une relecture garde la saisie en cours, sauf si le réglage a changé entre-temps.
      if (draft !== next.version) {
        setMode(next.mode);
        setAllowedLabelIds(next.allowedLabelIds);
        setUnclassified(Boolean(next.unclassified && next.unclassifiedAvailable));
        if (draft !== undefined) setNotice(changedPolicy);
      }
      if (conflictNotice) {
        setNotice(conflictNotice);
      } else if (update) {
        setNotice(t('La politique est enregistrée. Les liens visiteurs déjà émis pour l’organisation ont été révoqués.'));
      }
    } catch (error) {
      if (!controller.signal.aborted) {
        // Une panne de relecture garde le réglage affiché ; un accès retiré le vide.
        if (update || (error instanceof Error && 'status' in error && [401, 403, 404].includes(Number(error.status)))) setPolicy(undefined);
        setFailure(error instanceof Error ? error.message : unavailablePolicy);
      }
    } finally {
      if (pending.current === controller) pending.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }, [path, request]);

  useEffect(() => { if (open) void submit(); }, [open, submit]);

  const eligibleIds = new Set(policy?.labels.map(label => label.id));
  const hasIneligibleLabels = allowedLabelIds.some(id => !eligibleIds.has(id));
  const idsToSave = mode === 'closed' ? policy?.allowedLabelIds ?? [] : allowedLabelIds;
  const dirty = policy && (mode !== policy.mode || idsToSave.length !== policy.allowedLabelIds.length
    || idsToSave.some(id => !policy.allowedLabelIds.includes(id)) || (mode !== 'closed' && unclassified !== Boolean(policy.unclassified)));
  draftVersion.current = dirty ? policy.version : undefined;
  const canSave = !busy && dirty && (mode === 'closed' || (policy.available
    && (mode === 'read' || policy.contributionAvailable) && (unclassified || allowedLabelIds.length > 0) && !hasIneligibleLabels));

  return <SettingsBlock title={t('Liens visiteurs de l’organisation')}>
    <div className="workspace-details-content">
      <p className="workspace-help">{t('Autorisez les propriétaires de tableaux à créer des liens visiteurs pour les classifications que vous sélectionnez.')}</p>
      <p className="workspace-help">{t('Tout changement enregistré révoque les liens visiteurs déjà émis pour l’organisation.')}</p>
      {failure && <p className="workspace-error" role="alert">{failure}</p>}
      {notice && <p className="workspace-help" role="status">{notice}</p>}
      {busy && <p className="workspace-help" role="status">{policy ? t('Mise à jour de la politique…') : t('Chargement de la politique…')}</p>}
      {(failure || !policy) && !busy && <button type="button" className="button button-secondary workspace-fit" onClick={() => void submit()}>{t('Relire la politique')}</button>}
      {policy && <form className="workspace-details-content" onSubmit={event => {
        event.preventDefault();
        if (canSave) void submit({ mode, expectedVersion: policy.version, 
          ...(mode !== 'closed' && unclassified ? { allowedLabelIds: [], unclassified: true } : { allowedLabelIds: [...idsToSave].sort() }) });
      }}>
        <div className="workspace-form">
          <label>{t('Accès par lien visiteur')}
            <select value={mode} disabled={busy} onChange={event => {
              if (isMode(event.currentTarget.value)) setMode(event.currentTarget.value);
            }}>
              <option value="closed">{t('Fermé')}</option>
              <option value="read" disabled={!policy.available}>{t('Lecture seule')}</option>
              <option value="contribute" disabled={!policy.available || !policy.contributionAvailable}>{t('Lecture et contribution')}</option>
            </select>
          </label>
        </div>
        {!policy.available && <p className="workspace-help">{policy.closedByApplication ? t('L’administration générale de Canevif a fermé les liens visiteurs pour tous les espaces.') : t('Les réglages actuels de l’organisation empêchent l’ouverture des liens visiteurs.')}</p>}
        {mode !== 'closed' && <fieldset disabled={busy}>
          <legend>{t('Classifications autorisées')}</legend>
          {policy.labels.map(label => <div key={label.id}>
            <label><input type="checkbox" checked={allowedLabelIds.includes(label.id)} onChange={event => {
              const checked = event.currentTarget.checked;
              setAllowedLabelIds(ids => checked ? [...ids, label.id] : ids.filter(id => id !== label.id));
            }}/> {label.name}</label>
          </div>)}
          {policy.unclassifiedAvailable && <>
            <label><input type="checkbox" checked={unclassified} onChange={event => setUnclassified(event.currentTarget.checked)}/>{' '}{t('Tableaux sans classification')}</label>
            <p className="workspace-help">{t('Cet espace n’a publié aucune classification. Chaque propriétaire de tableau pourra donner un lien, sans autre choix. Publier une classification plus tard refermera ces liens.')}</p>
          </>}
          <p className="workspace-help" hidden={policy.unclassifiedAvailable}>{policy.labels.length === 0 ? t('Aucune classification publiée ne permet le partage par lien.')
            : t('Sélectionnez au moins une classification publiée.')}</p>
          {hasIneligibleLabels && <>
            <p className="workspace-help">{t('Des classifications sélectionnées ne permettent plus le partage par lien.')}</p>
            <button type="button" className="button button-secondary" onClick={() => setAllowedLabelIds(ids => ids.filter(id => eligibleIds.has(id)))}>
              {t('Retirer les classifications indisponibles')}
            </button>
          </>}
        </fieldset>}
        <button type="submit" className="button button-primary workspace-fit" disabled={!canSave}>{t('Enregistrer')}</button>
      </form>}
    </div>
  </SettingsBlock>;
}
