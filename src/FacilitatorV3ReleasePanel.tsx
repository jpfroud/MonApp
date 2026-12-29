import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Shield } from 'lucide-react';
import { useFocusOnceDrawn } from './keyboard/use-focus-once-drawn';
import { t } from './i18n/text.ts';

type Claim = { id: string; generation: number; label: string; x: number; y: number; outside: boolean };
type ClaimPage = { version: 1; items: Claim[]; nextAfter: string | null };
export type V3ReleaseCommand = { operationId: string; expectedGeneration: number; expectedToken: string };
export type V3ReleaseTransport = {
  current: () => boolean;
  list: (after: string | undefined, signal: AbortSignal) => Promise<unknown>;
  read: (id: string, signal: AbortSignal) => Promise<unknown>;
  release: (id: string, command: V3ReleaseCommand, signal: AbortSignal) => Promise<void>;
};

function parsePage(value: unknown): ClaimPage {
  const page = value as Partial<ClaimPage> | null;
  if (!page || page.version !== 1 || !Array.isArray(page.items) || page.items.length > 50
    || (page.nextAfter !== null && typeof page.nextAfter !== 'string') || page.items.some(item => !item
      || typeof item.id !== 'string' || !Number.isSafeInteger(item.generation) || typeof item.label !== 'string'
      || !Number.isFinite(item.x) || !Number.isFinite(item.y) || typeof item.outside !== 'boolean')) {
    throw new Error(t('La liste des protections est illisible.'));
  }
  return page as ClaimPage;
}

function claimName(claim: Claim) {
  return `${claim.label || t('Forme sans texte')} · ${claim.x}, ${claim.y}`;
}

export default function FacilitatorV3ReleasePanel({ transport }: { transport: V3ReleaseTransport }) {
  const [open, setOpen] = useState(false);
  const [after, setAfter] = useState<string>();
  const [reload, setReload] = useState(0);
  const [result, setResult] = useState<{ transport: V3ReleaseTransport; after?: string; reload: number; page?: ClaimPage; error?: string }>();
  const [confirmation, setConfirmation] = useState<{ claim: Claim; command: V3ReleaseCommand }>();
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState('');
  const action = useRef<AbortController | null>(null);
  const confirmButton = useRef<HTMLButtonElement>(null);
  const refreshButton = useRef<HTMLButtonElement>(null);
  const focusOnceDrawn = useFocusOnceDrawn();
  const page = result?.transport === transport && result.after === after && result.reload === reload ? result.page : undefined;
  const error = result?.transport === transport && result.after === after && result.reload === reload ? result.error : undefined;

  useEffect(() => {
    setConfirmation(undefined);
    setBusy(false);
    setActionError('');
    return () => { action.current?.abort(); action.current = null; };
  }, [transport, open]);

  useLayoutEffect(() => {
    if (confirmation && !busy) confirmButton.current?.focus({ preventScroll: true });
  }, [confirmation, busy]);

  useEffect(() => {
    if (!open || !transport.current()) return;
    const controller = new AbortController();
    void transport.list(after, controller.signal).then(input => {
      if (!controller.signal.aborted && transport.current()) setResult({ transport, after, reload, page: parsePage(input) });
    }).catch(failure => {
      if (!controller.signal.aborted && transport.current()) setResult({ transport, after, reload, error: failure instanceof Error ? failure.message : t('La liste est indisponible.') });
    });
    return () => controller.abort();
  }, [transport, open, after, reload]);

  async function prepare(claim: Claim) {
    if (!transport.current() || action.current) return;
    const controller = new AbortController();
    action.current = controller;
    setBusy(true);
    setConfirmation(undefined);
    setActionError('');
    try {
      const state = await transport.read(claim.id, controller.signal) as { mode?: unknown; generation?: unknown; token?: unknown } | null;
      if (controller.signal.aborted || !transport.current()) return;
      if (!state || state.mode !== 'facilitator' || state.generation !== claim.generation || typeof state.token !== 'string' || !state.token) {
        setReload(value => value + 1);
        throw new Error(t('La protection a changé. Relisez la liste.'));
      }
      setConfirmation({ claim, command: { operationId: crypto.randomUUID(), expectedGeneration: claim.generation, expectedToken: state.token } });
    } catch (failure) {
      if (!controller.signal.aborted && transport.current()) setActionError(failure instanceof Error ? failure.message : t('La protection est indisponible.'));
    } finally {
      if (action.current === controller) { action.current = null; setBusy(false); }
    }
  }

  async function release() {
    if (!confirmation || !transport.current() || action.current) return;
    const { claim, command } = confirmation;
    const controller = new AbortController();
    action.current = controller;
    setBusy(true);
    setActionError('');
    try {
      await transport.release(claim.id, command, controller.signal);
      if (!controller.signal.aborted && transport.current()) {
        setConfirmation(undefined);
        setReload(value => value + 1);
        focusOnceDrawn(() => refreshButton.current);
      }
    } catch (failure) {
      if (!controller.signal.aborted && transport.current()) setActionError(failure instanceof Error ? failure.message : t('Le retrait n’a pas été confirmé.'));
    } finally {
      if (action.current === controller) { action.current = null; setBusy(false); }
    }
  }

  function refresh() {
    setConfirmation(undefined);
    setActionError('');
    setAfter(undefined);
    setReload(value => value + 1);
  }

  return <details className="workshop-tool-options" onToggle={event => {
    setOpen(event.currentTarget.open);
    if (event.currentTarget.open) refresh();
  }}>
    <summary>{t('Protections d’animation des formes')}</summary>
    {open && <div className="stack-form">
      {error && <p className="form-error" role="alert">{error}</p>}
      {!page && !error && <p className="field-hint" role="status">{t('Chargement des protections…')}</p>}
      {page?.items.length === 0 && <p className="field-hint">{t('Aucune protection de forme dans cette page.')}</p>}
      {page && <ul className="history-list">{page.items.map(claim => <li key={claim.id}>
        <Shield size={15} aria-hidden="true"/>
        <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}><strong>{claimName(claim)}</strong>{claim.outside && <small>{t('Hors des limites du canevas')}</small>}</span>
        <button type="button" className="text-button" disabled={busy || Boolean(confirmation)}
          aria-label={t('Lever la protection de {claimName}', { claimName: claimName(claim) })} onClick={() => void prepare(claim)}>{t('Lever')}</button>
      </li>)}</ul>}
      {confirmation && <fieldset className="arrangement-controls">
        <legend>{t('Lever la protection de {claimName}', { claimName: claimName(confirmation.claim) })}</legend>
        <p>{t('Les personnes autorisées à modifier le tableau pourront à nouveau déplacer cette forme.')}</p>
        <div className="arrangement-buttons">
          <button ref={confirmButton} type="button" className="button button-primary" disabled={busy} onClick={() => void release()}>
            {actionError ? t('Reprendre le retrait') : t('Confirmer le retrait')}
          </button>
          <button type="button" className="button button-secondary" disabled={busy} onClick={() => { setConfirmation(undefined); setActionError(''); }}>{t('Annuler')}</button>
        </div>
      </fieldset>}
      {busy && <p className="field-hint" role="status">{confirmation ? t('Enregistrement du retrait…') : t('Vérification de la protection…')}</p>}
      {actionError && <p className="form-error" role="alert">{actionError}</p>}
      <div className="arrangement-buttons">
        <button ref={refreshButton} type="button" className="button button-secondary" disabled={busy} onClick={refresh}>{t('Actualiser la liste')}</button>
        {page?.nextAfter && <button type="button" className="button button-secondary" disabled={busy || Boolean(confirmation)}
          onClick={() => setAfter(page.nextAfter ?? undefined)}>{t('Protections suivantes')}</button>}
      </div>
    </div>}
  </details>;
}
