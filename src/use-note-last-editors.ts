import { useLayoutEffect, useRef, useState } from 'react';
import { t } from './i18n/text.ts';
import { readName } from './visitor/visitor-names';

export type NoteEditor = { objectId: string; badge?: true } & (
  { kind: 'anonymous' | 'unknown' } | { kind: 'member' | 'visitor'; key: string; name: string });
export type NoteEditorSnapshot = { revision: number; editors: NoteEditor[]; nativeObjects?: true; allObjects?: true };
type EditorState = NoteEditorSnapshot & { scope: string; outdated?: boolean };

export function noteEditorName(editor: NoteEditor | undefined) {
  if (!editor || editor.kind === 'unknown') return t('Attribution indisponible');
  if ('name' in editor) return editor.kind === 'visitor' ? readName(editor.name) : editor.name;
  return t('Anonyme');
}

/** Attente avant de relire après des échecs : 2 s, puis le double, jusqu’à 30 s. */
const retryPause = (failures: number) => Math.min(1_000 * 2 ** failures, 30_000);

/** Une longue lecture se paie d’une longue attente : sur un grand tableau qui change sans cesse, relire prend au plus un cinquième du temps. */
const restAfter = (duration: number) => Math.min(4 * duration, 5_000);

/** `pause` : attente avant de relire après une modification, en millisecondes. */
export function useNoteLastEditors(scope: string | undefined,
  load: (signal: AbortSignal) => Promise<NoteEditorSnapshot>, authorized: () => boolean, pause = 140) {
  const [snapshot, setSnapshot] = useState<EditorState>();
  const invalidate = useRef<((revision?: number) => void) | undefined>(undefined);
  const reschedule = useRef<(() => void) | undefined>(undefined);
  const latestPause = useRef(pause);
  useLayoutEffect(() => {
    latestPause.current = pause;
    reschedule.current?.();
  }, [pause]);
  useLayoutEffect(() => {
    setSnapshot(undefined);
    if (!scope) return;
    const activeScope = scope;
    const lifetime = new AbortController();
    let active = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let required = -1;
    let confirmed = -2;
    let requested = 0;
    let completed = -1;
    let failures = 0;
    let duration = 0;
    function schedule() {
      if ((required <= confirmed && requested === completed) || active || timer !== undefined || lifetime.signal.aborted) return;
      timer = setTimeout(() => void read(), failures ? retryPause(failures) : requested === completed ? Math.max(latestPause.current, restAfter(duration)) : 0);
    }
    function unschedule() {
      clearTimeout(timer);
      timer = undefined;
    }
    async function read() {
      timer = undefined;
      active = true;
      const attempted = required;
      const request = requested;
      try {
        if (!authorized()) throw new Error(t('Attribution suspendue.'));
        const started = performance.now();
        const result = await load(AbortSignal.any([lifetime.signal, AbortSignal.timeout(8_000)]));
        duration = performance.now() - started;
        if (lifetime.signal.aborted) return;
        if (!authorized() || !Number.isSafeInteger(result.revision) || !Array.isArray(result.editors) || result.revision < attempted) {
          throw new Error(t('Attribution inutilisable.'));
        }
        failures = 0;
        // Sur un tableau qui change sans cesse, une réponse déjà dépassée vaut mieux qu’aucune : la suivante la remplace.
        if (request === requested) {
          confirmed = result.revision;
          completed = request;
          setSnapshot({ ...result, scope: activeScope, outdated: confirmed < required });
        }
      } catch {
        if (lifetime.signal.aborted) return;
        failures++;
        setSnapshot(undefined);
      }
      active = false;
      schedule();
    }
    invalidate.current = revision => {
      if (revision === undefined) {
        requested++;
        failures = 0;
        unschedule();
        setSnapshot(undefined);
      } else if (required < revision) {
        required = revision;
        if (confirmed < revision) setSnapshot(current => current && !current.outdated ? { ...current, outdated: true } : current);
      }
      schedule();
    };
    reschedule.current = () => {
      if (timer === undefined || failures) return;
      unschedule();
      schedule();
    };
    schedule();
    return () => {
      invalidate.current = undefined;
      reschedule.current = undefined;
      lifetime.abort();
      clearTimeout(timer);
    };
  }, [authorized, load, scope]);
  const latest = snapshot?.scope === scope ? snapshot : undefined;
  /** `latest` peut être dépassée d’une modification ; `editors` ne l’est jamais. */
  return { editors: latest?.outdated ? undefined : latest, latest, invalidate };
}
