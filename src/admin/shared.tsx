import { useCallback, useEffect, useId, useRef, useState, type ReactNode, type Ref } from 'react';
import { ApiError, request, useRevalidation } from '../home/workspace-api';
import { t } from '../i18n/text.ts';

export const accountRequest = (accountId: string) => <T,>(path: string, signal = AbortSignal.timeout(8_000), method?: string, body?: unknown) =>
  request<T>(path, signal, method, body, { 'X-Canevif-Account': accountId });

/** Durées proposées pour un lien visiteur, dans un espace comme dans toute l’installation. */
export const visitorDurations: [number, string][] = [[24, t('1 jour')], [168, t('7 jours')], [720, t('30 jours')], [2160, t('90 jours')], [8760, t('1 an')]];
export const visitorDurationName = (hours: number) => visitorDurations.find(([value]) => value === hours)?.[1] ?? t('{hours} heures', { hours });

/** Une action à la fois ; rien ne se passe après la fermeture. */
export function useAction() {
  const lifetime = useRef<AbortController | null>(null);
  const working = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    lifetime.current = controller;
    return () => { controller.abort(); lifetime.current = null; };
  }, []);

  async function run<T>(work: (signal: AbortSignal) => Promise<T>, done: (result: T) => void) {
    const signal = lifetime.current?.signal;
    if (!signal || working.current) return false;
    working.current = true;
    setBusy(true);
    setError('');
    try {
      const result = await work(signal);
      if (signal.aborted) return false;
      done(result);
      return true;
    } catch (failure) {
      if (!signal.aborted) setError(failure instanceof ApiError ? failure.message : t('La réponse du serveur est indisponible.'));
      return false;
    } finally {
      working.current = false;
      if (!signal.aborted) setBusy(false);
    }
  }

  return { run, busy, error };
}

export function Feedback({ error, refresh }: { error: string; refresh?: () => void }) {
  return error ? <p className="workspace-error" role="alert">{error}{refresh && <> <button type="button" className="text-button" onClick={refresh}>{t('Réessayer')}</button></>}</p> : null;
}

/** Relue à chaque ouverture. Une panne garde la dernière lecture ; un accès retiré la vide. */
export function useRead<T>(path: string, key: string, accountId: string, open: boolean, revision = 0) {
  const reading = useRef<AbortController | null>(null);
  const [state, setState] = useState<{ data: T | null; failure: ApiError | null }>({ data: null, failure: null });
  const refresh = useCallback(() => {
    reading.current?.abort();
    if (!open) return;
    const read = new AbortController();
    reading.current = read;
    void accountRequest(accountId)<Record<string, T | undefined>>(path, read.signal).then(({ [key]: data }) => {
      if (!data) throw new Error(t('Réponse illisible.'));
      if (!read.signal.aborted) setState({ data, failure: null });
    }).catch((error: unknown) => {
      if (read.signal.aborted) return;
      const failure = error instanceof ApiError ? error : new ApiError(0, t('La réponse du serveur est indisponible.'));
      setState(current => ({ data: [401, 403, 404].includes(failure.status) ? null : current.data, failure }));
    });
  }, [path, key, accountId, open]);
  useEffect(() => {
    refresh();
    return () => reading.current?.abort();
  }, [refresh, revision]);
  useRevalidation(refresh);
  return { ...state, refresh };
}

/** Un réglage de l’administration, toujours visible sous son titre. */
export default function SettingsBlock({ title, className, titleRef, children }: {
  title: string; className?: string; titleRef?: Ref<HTMLHeadingElement>; children: ReactNode;
}) {
  const id = useId();
  return <section className={`admin-block${className ? ` ${className}` : ''}`} aria-labelledby={id}>
    <h2 id={id} ref={titleRef} tabIndex={titleRef ? -1 : undefined}>{title}</h2>
    {children}
  </section>;
}
