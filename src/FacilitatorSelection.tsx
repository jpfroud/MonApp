import { useEffect, useRef, useState, type ReactNode } from 'react';
import { usePressAction } from './use-press-action';
import './facilitator-selection.css';
import { plural, t } from './i18n/text.ts';

type Preview = { open: number; ordinary: number; facilitator: number; version: string };
type Change = { mode: 'open' | 'facilitator'; version: string; requestId: string };
export type PendingProtection = {
  boardId: string; userId: string; v3: boolean;
  input: { draftScope: string; observedRevision: number; objectIds: string[] };
  preview: Preview;
  change: Change;
  /** À exécuter quand le reçu arrive enfin, pour garder l’étape d’annulation. */
  record?: (receipt: ProtectionReceipt) => void;
};
export type ProtectionReceipt = { requestId: string; changed: number; firstRevision: number; lastRevision: number };
export type ProtectionIntent = {
  size: number;
  v3: boolean;
  observedRevision: number;
  resume?: PendingProtection;
  current: () => boolean;
  read: (signal: AbortSignal) => Promise<{ preview: Preview }>;
  write: (change: Change, preview: Preview, signal: AbortSignal) => Promise<{ receipt: ProtectionReceipt }>;
  refused: (failure: unknown) => string | undefined;
};

const stale = t('La sélection a changé. Rouvrez le verrou d’animation.');

function validPreview(preview: Preview, total: number) {
  return preview && typeof preview.version === 'string' && /^[a-f0-9]{64}$/.test(preview.version)
    && [preview.open, preview.ordinary, preview.facilitator].every(value => Number.isSafeInteger(value) && value >= 0)
    && preview.open + preview.ordinary + preview.facilitator === total;
}

const unreadable = t('Le décompte des verrous est illisible.');
const affectedBy = (mode: Change['mode'], preview: Preview) => mode === 'facilitator' ? preview.open : preview.facilitator;

async function confirmProtection(intent: ProtectionIntent, change: Change, preview: Preview, signal: AbortSignal) {
  const count = affectedBy(change.mode, preview);
  const result = await intent.write(change, preview, AbortSignal.any([signal, AbortSignal.timeout(8000)]));
  const receipt = result?.receipt;
  if (receipt?.requestId !== change.requestId || receipt.changed !== count
    || !Number.isSafeInteger(receipt.firstRevision) || !Number.isSafeInteger(receipt.lastRevision)
    || receipt.firstRevision <= intent.observedRevision || receipt.lastRevision - receipt.firstRevision + 1 !== count) {
    throw new Error(t('Reçu incohérent.'));
  }
  return { receipt, message: change.mode === 'facilitator' ? plural(count, '{count} objet protégé pour l’animation.', '{count} objets protégés pour l’animation.', { count })
    : plural(count, 'Protection retirée sur {count} objet.', 'Protection retirée sur {count} objets.', { count }) };
}

/** Applique un niveau de verrou sans étape intermédiaire ; « false » si aucun objet n’est concerné. */
export async function applyProtection(intent: ProtectionIntent, mode: Change['mode'], signal: AbortSignal) {
  if (!intent.current()) throw new Error(stale);
  const data = await intent.read(AbortSignal.any([signal, AbortSignal.timeout(6500)]));
  if (!intent.current()) throw new Error(stale);
  if (!validPreview(data?.preview, intent.size)) throw new Error(unreadable);
  if (!affectedBy(mode, data.preview)) return false;
  return confirmProtection(intent, { mode, version: data.preview.version, requestId: crypto.randomUUID() }, data.preview, signal);
}

export default function FacilitatorSelection({ intent, complete, close, render }: {
  intent: ProtectionIntent;
  complete: (message: string) => void;
  close: () => void;
  render: (content: ReactNode, busy: boolean) => ReactNode;
}) {
  const [preview, setPreview] = useState<Preview | undefined>(intent.resume?.preview);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState<Change | undefined>(intent.resume?.change);
  const [busy, setBusy] = useState(false);
  const flight = useRef<AbortController | null>(null);
  const press = usePressAction();
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function read() {
      try {
        if (!intent.current()) { setError(stale); return; }
        const data = await intent.read(AbortSignal.any([signal, AbortSignal.timeout(6500)]));
        if (signal.aborted) return;
        if (!intent.current()) setError(stale);
        else if (!validPreview(data?.preview, intent.size)) setError(unreadable);
        else setPreview(data.preview);
      } catch (failure) {
        if (!signal.aborted) setError(intent.refused(failure) ?? t('Impossible de vérifier les verrous. Rouvrez la sélection.'));
      } finally {
        if (flight.current === controller) flight.current = null;
      }
    }
    if (!intent.resume) { flight.current = controller; void read(); }
    return () => { controller.abort(); flight.current?.abort(); flight.current = null; };
  }, [intent]);

  async function apply(mode: Change['mode']) {
    if (!preview || flight.current || busy || error) return;
    if (!retry && !intent.current()) { setError(stale); return; }
    // A broadcast can arrive before the HTTP receipt. Only the original request may be replayed.
    const input = retry ?? { mode, version: preview.version, requestId: crypto.randomUUID() };
    const controller = new AbortController();
    flight.current = controller;
    setBusy(true);
    try {
      const { message, receipt } = await confirmProtection(intent, input, preview, controller.signal);
      if (controller.signal.aborted) return;
      intent.resume?.record?.(receipt);
      complete(message);
    } catch (failure) {
      if (controller.signal.aborted) return;
      const refusal = intent.refused(failure);
      if (refusal) { setRetry(undefined); setError(refusal); }
      else setRetry(input);
    } finally {
      if (flight.current === controller) {
        flight.current = null;
        setBusy(false);
      }
    }
  }

  const affected = preview && retry ? affectedBy(retry.mode, preview) : 0;
  const warning = error || (!retry && !busy && !intent.current() ? stale : '');
  return render(<div className="facilitator-selection stack-form">
    {warning ? <p role="alert" className="form-error">{warning}</p>
      : retry ? <p role="alert">{retry.mode === 'facilitator'
        ? plural(affected, 'La réponse manque. Reprenez la demande initiale pour protéger {count} objet.', 'La réponse manque. Reprenez la demande initiale pour protéger {count} objets.', { count: affected })
        : plural(affected, 'La réponse manque. Reprenez la demande initiale pour retirer la protection de {count} objet.', 'La réponse manque. Reprenez la demande initiale pour retirer la protection de {count} objets.', { count: affected })}</p>
      : !preview ? <p role="status">{t('Vérification des verrous…')}</p>
      : <>
        <p>{t('Seules les personnes qui animent le tableau peuvent retirer cette protection.')}</p>
        <dl>{([[t('Libres'), preview.open], [t('Verrous ordinaires'), preview.ordinary], [t('Protégés'), preview.facilitator]] as const)
          .map(([label, count]) => <div key={label}><dt>{label}</dt><dd>{count}</dd></div>)}</dl>
        {preview.ordinary > 0 && <p className="field-hint">{t('Les verrous ordinaires restent en place.')}</p>}
        {preview.open + preview.facilitator > 0 && <p className="field-hint">{t('Chaque action concerne tous les objets indiqués. Pour agir sur une partie du lot, sélectionnez-la séparément.')}</p>}
      </>}
    {busy && <p role="status">{t('Confirmation en cours…')}</p>}
    <div className="dialog-actions">
      <button type="button" className="button button-secondary" disabled={busy} onClick={close}>
        {warning || retry || preview?.ordinary === intent.size ? t('Fermer') : t('Annuler')}
      </button>
      {retry && <button type="button" className="button button-primary" disabled={busy}
        {...press(() => void apply(retry.mode), busy)}>{t('Reprendre la confirmation')}</button>}
      {preview && !warning && !retry && <>
        {preview.facilitator > 0 && <button type="button" disabled={busy} className="button button-secondary"
          {...press(() => void apply('open'), busy)}>{t('Retirer la protection ({facilitator})', { facilitator: preview.facilitator })}</button>}
        {preview.open > 0 && <button type="button" disabled={busy} className="button button-primary"
          {...press(() => void apply('facilitator'), busy)}>{t('Protéger ({open})', { open: preview.open })}</button>}
      </>}
    </div>
  </div>, busy);
}
