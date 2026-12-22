import { useLayoutEffect, useRef, useState } from 'react';

export type NoteEditor = { objectId: string; badge?: true } & (
  { kind: 'anonymous' | 'unknown' } | { kind: 'member' | 'visitor'; key: string; name: string });
export type NoteEditorSnapshot = { revision: number; editors: NoteEditor[]; nativeObjects?: true };
type EditorState = NoteEditorSnapshot & { scope: string; outdated?: true };

export function noteEditorName(editor: NoteEditor | undefined) {
  if (!editor || editor.kind === 'unknown') return 'Attribution indisponible';
  return 'name' in editor ? editor.name : 'Anonyme';
}

/** `pause` : attente avant de relire après une modification, en millisecondes. */
export function useNoteLastEditors(scope: string | undefined,
  load: (signal: AbortSignal) => Promise<NoteEditorSnapshot>, authorized: () => boolean, pause = 140) {
  const [snapshot, setSnapshot] = useState<EditorState>();
  const invalidate = useRef<((revision?: number) => void) | undefined>(undefined);
  const latestPause = useRef(pause);
  latestPause.current = pause;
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
    function schedule(revision?: number) {
      if (revision === undefined) {
        requested++;
        setSnapshot(undefined);
      }
      if (revision !== undefined && required < revision) {
        required = revision;
        if (confirmed < revision) setSnapshot(current => current && !current.outdated && current.revision < revision ? { ...current, outdated: true } : current);
      }
      if ((required <= confirmed && requested === completed) || active || timer !== undefined || lifetime.signal.aborted) return;
      timer = setTimeout(() => {
        timer = undefined;
        if (!authorized()) { setSnapshot(undefined); return; }
        active = true;
        const attempted = required;
        const request = requested;
        void load(AbortSignal.any([lifetime.signal, AbortSignal.timeout(8_000)])).then(result => {
          if (lifetime.signal.aborted) return;
          if (!authorized() || !Number.isSafeInteger(result.revision) || !Array.isArray(result.editors) || result.revision < attempted) {
            setSnapshot(undefined);
            return;
          }
          if (result.revision < required || requested !== request) return;
          confirmed = result.revision;
          completed = request;
          setSnapshot({ ...result, scope: activeScope });
        }).catch(() => {
          if (!lifetime.signal.aborted) setSnapshot(undefined);
        }).finally(() => {
          active = false;
          if (attempted < required || request !== requested) schedule(required);
        });
      }, revision === undefined ? 0 : latestPause.current);
    }
    invalidate.current = schedule;
    schedule();
    return () => {
      invalidate.current = undefined;
      lifetime.abort();
      clearTimeout(timer);
    };
  }, [authorized, load, scope]);
  const current = snapshot?.scope === scope ? snapshot : undefined;
  return { editors: current?.outdated ? undefined : current, renewing: current !== undefined, invalidate };
}

/** Pendant qu’une lecture se renouvelle, la précédente reste affichée au lieu de clignoter. */
export function useSettled<T>(value: T | undefined, renewing: boolean) {
  const settled = useRef(value);
  if (value || !renewing) settled.current = value;
  return settled.current;
}
