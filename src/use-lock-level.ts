import { useEffect, useRef, useState } from 'react';
import { parseLockState, type FacilitatorLockTransport } from './FacilitatorLock';

/** Qui peut lever un verrou : tout membre, ou seulement l’animateur ; « open » le retire. */
export type LockLevel = 'open' | 'member' | 'facilitator';

/** Niveau d’un verrou lu auprès du serveur ; un serveur antérieur ne connaît que le verrou ordinaire. */
export function readLockLevel(input: unknown): LockLevel {
  if (input === undefined) return 'member';
  const { mode } = parseLockState(input);
  return mode === 'ordinary' ? 'member' : mode;
}

type Request = { id: string; level: LockLevel; until: number; stepped?: boolean };
const patience = 10_000;

/**
 * Change un verrou en une seule action. Le serveur passe par l’état libre entre deux niveaux :
 * chaque étape repart donc de l’état confirmé, jusqu’au niveau demandé.
 */
export function useLockLevel({ id, transport, setLocked, report }: {
  id?: string;
  /** Absent tant qu’une modification de l’objet attend sa confirmation. */
  transport?: FacilitatorLockTransport;
  setLocked: (locked: boolean) => void;
  report: (message: string) => void;
}) {
  const [wanted, setWanted] = useState<Request>();
  const commands = useRef({ setLocked, report });
  commands.current = { setLocked, report };

  useEffect(() => {
    if (!wanted) return;
    if (wanted.id !== id) { setWanted(undefined); return; }
    const { level, until, stepped } = wanted;
    let next = 0;
    const expiry = window.setTimeout(() => {
      setWanted(undefined);
      commands.current.report('Le verrou n’a pas été confirmé. Vérifiez son état avant de réessayer.');
    }, Math.max(0, until - performance.now()));
    const controller = new AbortController();
    const { signal } = controller;
    const again = () => { next = window.setTimeout(() => setWanted({ ...wanted, stepped: true }), 150); };

    async function advance(lock: FacilitatorLockTransport) {
      const input = await lock.read(signal);
      if (signal.aborted) return;
      // Un serveur antérieur ne connaît que le verrou ordinaire.
      if (input === undefined) {
        setWanted(undefined);
        if (level === 'facilitator') commands.current.report('Ce serveur ne propose pas encore le verrou réservé aux animateurs.');
        else commands.current.setLocked(level === 'member');
        return;
      }
      const { mode, generation, token } = parseLockState(input);
      if (level === (mode === 'ordinary' ? 'member' : mode)) { setWanted(undefined); return; }
      if (mode === 'ordinary' || mode === 'open' && level === 'member') {
        commands.current.setLocked(mode === 'open');
        if (level === 'facilitator') again();
        else setWanted(undefined);
        return;
      }
      await lock.write({ operationId: crypto.randomUUID(), mode: mode === 'open' ? 'facilitator' : 'open',
        expectedGeneration: generation, expectedToken: token }, signal);
      if (signal.aborted) return;
      if (level === 'member') again();
      else setWanted(undefined);
    }

    if (transport) advance(transport).catch(failure => {
      if (signal.aborted) return;
      // Entre deux étapes, l’objet peut encore attendre la confirmation de la première.
      if (stepped) { again(); return; }
      setWanted(undefined);
      commands.current.report(failure instanceof Error ? failure.message : 'L’état du verrou est indisponible.');
    });
    return () => {
      controller.abort();
      window.clearTimeout(expiry);
      window.clearTimeout(next);
    };
  }, [wanted, id, transport]);

  return {
    pending: Boolean(wanted && wanted.id === id),
    change: (level: LockLevel) => { if (id) setWanted({ id, level, until: performance.now() + patience }); },
  };
}
