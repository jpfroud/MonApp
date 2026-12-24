import { useCallback, useEffect, useRef, useState } from 'react';
import SettingsBlock from './admin/shared';
import { t } from './i18n/text.ts';

type Policy = { enabled: boolean; available: boolean; version: number };
type Props = {
  path: string;
  open: boolean;
  request: <T>(path: string, signal?: AbortSignal, method?: string, body?: unknown) => Promise<T>;
};

function policyInput(value: unknown): Policy {
  if (!value || typeof value !== 'object' || !('enabled' in value) || typeof value.enabled !== 'boolean'
    || !('available' in value) || typeof value.available !== 'boolean' || !('version' in value)
    || typeof value.version !== 'number' || !Number.isSafeInteger(value.version) || value.version < 0) {
    throw new Error(t('La politique de participation est indisponible.'));
  }
  return { enabled: value.enabled, available: value.available, version: value.version };
}

export default function OrganizationActivityAudience({ path, open, request }: Props) {
  const pending = useRef<AbortController | null>(null);
  const [policy, setPolicy] = useState<Policy>();
  const [enabled, setEnabled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  const [notice, setNotice] = useState('');
  /** Version du réglage quand une saisie attend d’être enregistrée. */
  const draftVersion = useRef<number | undefined>(undefined);
  draftVersion.current = policy && enabled !== policy.enabled ? policy.version : undefined;
  const submit = useCallback(async (update?: { enabled: boolean; expectedVersion: number }) => {
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setFailure('');
    setNotice('');
    try {
      const received = await request<{ policy?: unknown }>(path, controller.signal, update ? 'PUT' : 'GET', update);
      if (controller.signal.aborted) return;
      const next = policyInput(received.policy);
      const draft = update ? undefined : draftVersion.current;
      setPolicy(next);
      // Une relecture garde la saisie en cours, sauf si le réglage a changé entre-temps.
      if (draft !== next.version) {
        setEnabled(next.enabled);
        if (draft !== undefined) setNotice(t('La politique a changé. Vérifiez les réglages actualisés avant d’enregistrer de nouveau.'));
      }
      if (update) setNotice(next.enabled ? t('Les invitations à une activité sont autorisées.') : t('Les invitations de l’organisation ont été retirées.'));
    } catch (error) {
      if (!controller.signal.aborted) {
        // Une panne de relecture garde le réglage affiché ; un accès retiré le vide.
        if (update || (error instanceof Error && 'status' in error && [401, 403, 404].includes(Number(error.status)))) setPolicy(undefined);
        setFailure(error instanceof Error ? error.message : t('La politique de participation est indisponible.'));
      }
    } finally {
      if (pending.current === controller) pending.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }, [path, request]);

  useEffect(() => () => { pending.current?.abort(); pending.current = null; }, []);
  useEffect(() => { if (open) void submit(); }, [open, submit]);

  return <SettingsBlock title={t('Invitations aux activités')}>
    <div className="workspace-details-content">
      <p className="workspace-help">{t('Le propriétaire d’un tableau éligible pourra partager une activité temporaire par QR ou code. Les invités accèdent à la question, à leur réponse et aux résultats agrégés.')}</p>
      {failure && <p className="workspace-error" role="alert">{failure}</p>}
      {notice && <p className="workspace-help" role="status">{notice}</p>}
      {(failure || !policy) && (busy ? <p className="workspace-help" role="status">{t('Chargement de la politique…')}</p> :
        <button type="button" className="button button-secondary workspace-fit" onClick={() => void submit()}>{t('Actualiser la politique')}</button>)}
      {policy && <form className="workspace-details-content" onSubmit={event => {
        event.preventDefault();
        if (enabled !== policy.enabled && (!enabled || policy.available)) void submit({ enabled, expectedVersion: policy.version });
      }}>
        <label><input type="checkbox" checked={enabled} disabled={busy || (!policy.available && !policy.enabled)}
          onChange={event => setEnabled(event.currentTarget.checked)}/>{' '}{t('Autoriser les invitations à une activité')}</label>
        {!policy.available && <p className="workspace-help">{t('Les réglages HTTPS ou SSO actuels ne permettent pas d’ouvrir les activités aux invités.')}</p>}
        <button type="submit" className="button button-primary workspace-fit" disabled={busy || enabled === policy.enabled || (enabled && !policy.available)}>
          {t('Enregistrer la politique')}
        </button>
      </form>}
    </div>
  </SettingsBlock>;
}
