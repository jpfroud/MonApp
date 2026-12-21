import { useEffect, useRef, useState, type ReactNode } from 'react';

type LockMode = 'open' | 'ordinary' | 'facilitator';
type LockState = { mode: LockMode; generation: number; token: string | null };
type Transition = {
  operationId: string;
  expectedGeneration: number;
  expectedToken: string | null;
  mode: 'open' | 'facilitator';
};

export type FacilitatorLockTransport = {
  releaseOnly?: boolean;
  read: (signal: AbortSignal) => Promise<unknown>;
  write: (transition: Transition, signal: AbortSignal) => Promise<void>;
};

type Reading = { kind: 'verified'; state: LockState } | { kind: 'legacy' } | { kind: 'failure'; message: string };
type Observation = { transport: FacilitatorLockTransport; locked: boolean; reading: Reading };

function parseLockState(input: unknown): LockState {
  if (!input || typeof input !== 'object') throw new Error('L’état du verrou est illisible.');
  const { mode, generation, token } = input as Partial<LockState>;
  if ((mode !== 'open' && mode !== 'ordinary' && mode !== 'facilitator')
    || typeof generation !== 'number' || !Number.isSafeInteger(generation)
    || (mode === 'facilitator' ? typeof token !== 'string' || !token : token !== null)) {
    throw new Error('L’état du verrou est illisible.');
  }
  return { mode, generation, token: token ?? null };
}

type QuickLock = {
  current: () => boolean;
  close: () => void;
  render: (content: ReactNode, busy: boolean) => ReactNode;
};

export default function FacilitatorLock({ locked, transport, onOrdinaryLock, quick }: {
  locked: boolean;
  transport: FacilitatorLockTransport;
} & ({ onOrdinaryLock: (locked: boolean) => void; quick?: never } | { quick: QuickLock; onOrdinaryLock?: never })) {
  const request = useRef<AbortController | null>(null);
  const [observation, setObservation] = useState<Observation | null>(null);
  const [confirmation, setConfirmation] = useState<LockState | null>(null);
  const [writing, setWriting] = useState(false);
  const [reload, setReload] = useState(0);
  const [feedback, setFeedback] = useState('');

  useEffect(() => {
    setWriting(false);
    setFeedback('');
    return () => {
      request.current?.abort();
      request.current = null;
    };
  }, [transport]);

  useEffect(() => {
    setObservation(null);
    setConfirmation(null);
    if (writing) return;
    const controller = new AbortController();
    async function read() {
      let reading: Reading;
      try {
        const input = await transport.read(controller.signal);
        reading = input === undefined ? { kind: 'legacy' } : { kind: 'verified', state: parseLockState(input) };
      } catch (failure) {
        reading = { kind: 'failure', message: failure instanceof Error ? failure.message : 'L’état du verrou est indisponible.' };
      }
      if (!controller.signal.aborted) setObservation({ transport, locked, reading });
    }
    void read();
    return () => controller.abort();
  }, [locked, reload, transport, writing]);

  const reading = observation?.transport === transport && observation.locked === locked ? observation.reading : null;
  const state = reading?.kind === 'verified' ? reading.state : null;
  const current = state && (state.mode !== 'open') === locked ? state : null;
  const action = current?.mode === 'facilitator' ? 'open' : current?.mode === 'open' && !transport.releaseOnly ? 'facilitator' : null;
  const confirming = action !== null && (quick !== undefined || confirmation === current);
  const ordinaryAllowed = !writing && !confirming && (reading?.kind === 'legacy' || (current !== null && current.mode !== 'facilitator'));

  async function submit() {
    if (!confirming || !current || !action || writing || request.current) return;
    if (quick && !quick.current()) { quick.close(); return; }
    const controller = new AbortController();
    request.current = controller;
    setConfirmation(null);
    setObservation(null);
    setFeedback('');
    setWriting(true);
    try {
      await transport.write({ operationId: crypto.randomUUID(), mode: action,
        expectedGeneration: current.generation, expectedToken: current.token }, controller.signal);
      if (!controller.signal.aborted) quick?.close();
    } catch (failure) {
      if (!controller.signal.aborted) {
        setFeedback(failure instanceof Error ? failure.message : 'La demande n’a pas été confirmée.');
      }
    } finally {
      if (request.current === controller) {
        request.current = null;
        setWriting(false);
      }
    }
  }

  const status = <>
    {writing && <p className="field-hint" role="status">Enregistrement du verrou…</p>}
    {!writing && !reading && <p className="field-hint" role="status">Vérification du verrou…</p>}
    {(reading?.kind === 'failure' || (state && !current)) && <>
      <p className="form-error" role="alert">{reading?.kind === 'failure' ? reading.message : 'Le verrou a changé. Relisez son état.'}</p>
      <button className="button button-secondary" type="button" onClick={() => setReload(value => value + 1)}>Relire le verrou</button>
    </>}
    {feedback && <p className="form-error" role="alert">{feedback}</p>}
  </>;
  const confirmLabel = action === 'facilitator' ? 'Confirmer le verrouillage' : 'Confirmer le déverrouillage';

  if (quick) return quick.render(<>
    {status}
    {reading?.kind === 'legacy' && <p role="status">Ce tableau ne prend pas en charge le verrou d’animation.</p>}
    {current?.mode === 'ordinary' && <p role="status">Cet objet porte un verrou ordinaire.</p>}
    {confirming && <p>{action === 'facilitator'
      ? 'Seul le propriétaire du tableau pourra déverrouiller cet objet.'
      : 'Les personnes autorisées à modifier le tableau pourront à nouveau déplacer cet objet.'}</p>}
    <div className="dialog-actions">
      <button className="button button-secondary" type="button" disabled={writing} onClick={quick.close}>Annuler</button>
      {confirming && !writing && <button className="button button-primary" type="button" autoFocus onClick={() => void submit()}>
        {confirmLabel}
      </button>}
    </div>
  </>, writing);

  return <div className="stack-form">
    {current?.mode !== 'facilitator' && <label className="checkbox-field">
      <input type="checkbox" checked={locked} disabled={!ordinaryAllowed} onChange={event => {
        if (ordinaryAllowed) onOrdinaryLock(event.currentTarget.checked);
      }}/> Verrouiller l’objet
    </label>}
    {current?.mode === 'facilitator' && <p className="field-hint" role="status">Verrou d’animation actif.</p>}
    {status}
    {action && !confirming && !writing && <button className="button button-secondary" type="button"
      onClick={() => setConfirmation(current)}>
      {action === 'facilitator' ? 'Verrouiller pour l’animation' : 'Lever le verrou d’animation'}
    </button>}
    {confirming && <fieldset className="arrangement-controls">
      <legend>{action === 'facilitator' ? 'Verrouiller pour l’animation' : 'Lever le verrou d’animation'}</legend>
      <div className="arrangement-buttons">
        <button className="button button-secondary" type="button" autoFocus onClick={() => void submit()}>
          {confirmLabel}
        </button>
        <button className="button button-secondary" type="button" onClick={() => setConfirmation(null)}>Annuler</button>
      </div>
    </fieldset>}
  </div>;
}

export type EditorUnlockTransport = {
  read: (signal: AbortSignal) => Promise<boolean>;
  current: () => boolean;
};

type UnlockCompletion = { accept: () => void; reject: (message?: string) => void };

export function EditorOrdinaryUnlock({ transport, pending, unlock }: {
  transport?: EditorUnlockTransport;
  pending: boolean;
  unlock: (completion: UnlockCompletion) => boolean;
}) {
  const active = useRef(transport);
  active.current = transport;
  const [reading, setReading] = useState<{ transport: EditorUnlockTransport; allowed: boolean; message?: string } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    active.current = transport;
    setSending(false);
    setError('');
    return () => { if (active.current === transport) active.current = undefined; };
  }, [transport]);

  useEffect(() => {
    setReading(null);
    if (!transport) return;
    const controller = new AbortController();
    async function read(current: EditorUnlockTransport) {
      try {
        const allowed = await current.read(controller.signal);
        if (!controller.signal.aborted) setReading({ transport: current, allowed });
      } catch (failure) {
        if (!controller.signal.aborted) setReading({ transport: current, allowed: false,
          message: failure instanceof Error ? failure.message : 'Le verrou n’a pas pu être vérifié.' });
      }
    }
    void read(transport);
    return () => controller.abort();
  }, [attempt, transport]);

  const current = reading?.transport === transport ? reading : null;
  const busy = pending || sending;
  const allowed = current?.allowed === true && !busy;
  function submit() {
    if (!transport || !allowed || !transport.current()) return;
    const requestTransport = transport;
    setSending(true);
    setError('');
    function complete(message?: string) {
      if (active.current !== requestTransport) return;
      setSending(false);
      if (message && requestTransport.current()) {
        setError(message);
        setReading(null);
        setAttempt(value => value + 1);
      }
    }
    if (!unlock({ accept: () => complete(), reject: message => complete(message || 'Le verrou n’a pas été levé.') })) {
      complete('Le verrou a changé ou n’a pas pu être levé.');
    }
  }

  return <div className="stack-form">
    <label className="checkbox-field">
      <input type="checkbox" checked={true} disabled={!allowed} onChange={submit}/> Verrouiller l’objet
    </label>
    {busy ? <p className="field-hint" role="status">Attente de la confirmation du déverrouillage…</p>
      : !transport ? <p className="field-hint">Reconnectez-vous pour vérifier le verrou.</p>
      : !current ? <p className="field-hint" role="status">Vérification du verrou…</p>
      : current.message ? <>
        <p className="form-error" role="alert">{current.message}</p>
        <button type="button" className="button button-secondary" onClick={() => setAttempt(value => value + 1)}>Relire le verrou</button>
      </> : !current.allowed && <p className="field-hint" role="status">Déverrouillage ordinaire indisponible.</p>}
    {error && <p className="form-error" role="alert">{error}</p>}
  </div>;
}
