import { useEffect, useRef, useState } from 'react';
import type { LockMode } from './lock-protection';
import { parseLockState, type FacilitatorLockTransport } from './FacilitatorLock';
import type { OpenAction } from './command-queue';
import { t } from './i18n/text.ts';

/** Qui peut lever un verrou : tout membre, ou seulement l’animateur ; « open » le retire. */
export type LockLevel = 'open' | 'member' | 'facilitator';

/** Niveau d’un verrou lu auprès du serveur ; un serveur antérieur ne connaît que le verrou ordinaire. */
export function readLockLevel(input: unknown): LockLevel {
  if (input === undefined) return 'member';
  const { mode } = parseLockState(input);
  return mode === 'ordinary' ? 'member' : mode;
}

type Request = { id: string; level: LockLevel; until: number; order: number; action: OpenAction; before?: LockMode; protection?: boolean; stepped?: boolean; written?: boolean; revision?: number };
const patience = 10_000;

/**
 * Change un verrou en une seule action. Le serveur passe par l’état libre entre deux niveaux :
 * chaque étape repart donc de l’état confirmé, jusqu’au niveau demandé.
 */
export function useLockLevel({ id, transport, setLocked, report, order, begin, settled }: {
  /** L’objet choisi, ou celui dont le verrou est en train de changer. */
  id?: string;
  /** Absent tant qu’une modification de l’objet attend sa confirmation. */
  transport?: FacilitatorLockTransport;
  setLocked: (id: string, locked: boolean) => void;
  report: (message: string) => void;
  /** Rang actuel de l’historique, relevé avant la première écriture. */
  order: () => number;
  /** Suit le changement jusqu’à son dernier effet : une annulation demandée entre-temps le vise en entier. */
  begin: (id: string) => OpenAction;
  /** Appelé après un changement qui pose ou lève une protection : ses étapes ne s’annulent qu’ensemble. */
  settled: (id: string, order: number, before: LockMode, after: LockMode, revision?: number) => void;
}) {
  const [wanted, setWanted] = useState<Request>();
  const commands = useRef({ setLocked, report, settled });
  commands.current = { setLocked, report, settled };
  const action = wanted?.action;
  useEffect(() => () => action?.done(), [action]);

  useEffect(() => {
    if (!wanted) return;
    if (wanted.id !== id) { setWanted(undefined); return; }
    // Un message du tableau peut relancer l’étape avant sa réponse : ce qui a été écrit reste noté sur la demande.
    const change = wanted;
    const { level, until, stepped } = change;
    let next = 0;
    const expiry = window.setTimeout(() => {
      setWanted(undefined);
      commands.current.report(t('Le verrou n’a pas été confirmé. Vérifiez son état avant de réessayer.'));
    }, Math.max(0, until - performance.now()));
    const controller = new AbortController();
    const { signal } = controller;
    const again = () => { next = window.setTimeout(() => setWanted({ ...change, stepped: true }), 150); };
    const finish = (after: LockMode) => {
      const { before } = change;
      if (change.protection && before) change.action.write(() => commands.current.settled(change.id, change.order, before, after, change.revision));
      // Un verrou ordinaire déjà écrit se clôt une fois ce changement retiré de l’écran, sinon « Annuler » attendrait encore.
      else if (!stepped && !change.written) change.action.done(true);
      setWanted(undefined);
    };

    async function advance(lock: FacilitatorLockTransport) {
      const input = await lock.read(signal);
      if (signal.aborted) return;
      // Un serveur antérieur ne connaît que le verrou ordinaire.
      if (input === undefined) {
        setWanted(undefined);
        if (level === 'facilitator') commands.current.report(t('Ce serveur ne propose pas encore le verrou réservé aux animateurs.'));
        else change.action.write(() => commands.current.setLocked(change.id, level === 'member'));
        return;
      }
      const { mode, generation, token } = parseLockState(input);
      if (level === (mode === 'ordinary' ? 'member' : mode)) { finish(mode); return; }
      change.before ??= mode;
      if (mode === 'ordinary' || mode === 'open' && level === 'member') {
        change.written = true;
        change.action.write(() => commands.current.setLocked(change.id, mode === 'open'));
        // La confirmation relance l’étape ; relue au niveau demandé, elle clôt le changement.
        again();
        return;
      }
      change.protection = true;
      change.revision = await lock.write({ operationId: crypto.randomUUID(), mode: mode === 'open' ? 'facilitator' : 'open',
        expectedGeneration: generation, expectedToken: token }, signal);
      if (signal.aborted) return;
      if (level === 'member') again();
      else finish(level);
    }

    if (transport) advance(transport).catch(failure => {
      if (signal.aborted) return;
      // Entre deux étapes, l’objet peut encore attendre la confirmation de la première.
      // Une écriture sans réponse a pu aboutir : relire l’état au lieu de conclure. Un refus du serveur porte un statut.
      if (stepped || change.protection && !(failure instanceof Error && 'status' in failure)) { again(); return; }
      setWanted(undefined);
      commands.current.report(failure instanceof Error ? failure.message : t('L’état du verrou est indisponible.'));
    });
    return () => {
      controller.abort();
      window.clearTimeout(expiry);
      window.clearTimeout(next);
    };
  }, [wanted, id, transport]);

  return {
    pending: Boolean(wanted && wanted.id === id),
    change: (level: LockLevel, target: string) => { setWanted({ id: target, level, until: performance.now() + patience, order: order(), action: begin(target) }); },
  };
}
