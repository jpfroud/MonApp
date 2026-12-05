import { useLayoutEffect, useRef, useState } from 'react';

type NoteEditor = { objectId: string; kind: 'anonymous' } |
  { objectId: string; kind: 'member' | 'visitor'; key: string; name: string };
export type NoteEditorSnapshot = { revision: number; editors: NoteEditor[] };
type EditorState = NoteEditorSnapshot & { scope: string };

export function useNoteLastEditors(scope: string | undefined,
  load: (signal: AbortSignal) => Promise<NoteEditorSnapshot>, authorized: () => boolean) {
  const [snapshot, setSnapshot] = useState<EditorState>();
  const invalidate = useRef<((revision?: number) => void) | undefined>(undefined);
  useLayoutEffect(() => {
    setSnapshot(undefined);
    if (!scope) return;
    const activeScope = scope;
    const lifetime = new AbortController();
    let active = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let required = -1;
    let confirmed = -2;
    function schedule(revision?: number) {
      if (revision !== undefined && required < revision) {
        required = revision;
        if (confirmed < revision) setSnapshot(current => current && current.revision < revision ? undefined : current);
      }
      if (required <= confirmed || active || timer !== undefined || lifetime.signal.aborted) return;
      timer = setTimeout(() => {
        timer = undefined;
        if (!authorized()) return;
        active = true;
        const attempted = required;
        void load(AbortSignal.any([lifetime.signal, AbortSignal.timeout(8_000)])).then(result => {
          if (lifetime.signal.aborted || !authorized()) return;
          if (!Number.isSafeInteger(result.revision) || !Array.isArray(result.editors)) return;
          if (result.revision < required) return;
          confirmed = result.revision;
          setSnapshot({ ...result, scope: activeScope });
        }).catch(() => {
          if (!lifetime.signal.aborted) setSnapshot(undefined);
        }).finally(() => {
          active = false;
          if (attempted < required) schedule();
        });
      }, revision === undefined ? 0 : 140);
    }
    invalidate.current = schedule;
    schedule();
    return () => {
      invalidate.current = undefined;
      lifetime.abort();
      clearTimeout(timer);
    };
  }, [authorized, load, scope]);
  return { editors: snapshot?.scope === scope ? snapshot : undefined, invalidate };
}
