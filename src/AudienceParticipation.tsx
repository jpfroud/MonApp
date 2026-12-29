import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { AudienceActivities } from './Activities';
import AudienceQuizRanking from './AudienceQuizRanking';
import { AudienceHttpError, audienceRequest, audienceSessionHeader, audienceSessionKey, isAudienceScope, normalizeAudienceCode } from './activity-audience';
import './workshop.css';
import './activity-participation.css';
import './audience-participation.css';
import { LanguageMenu } from './i18n/LanguageChoice';
import { keepForReload } from './i18n/reload-link.ts';
import { useFocusOnceDrawn } from './keyboard/use-focus-once-drawn';
import { t } from './i18n/text.ts';

function savedScope(): string | null {
  try {
    const scope = sessionStorage.getItem(audienceSessionKey);
    return isAudienceScope(scope) ? scope : null;
  } catch {
    return null;
  }
}

function rememberScope(scope: string | null) {
  try {
    if (scope) sessionStorage.setItem(audienceSessionKey, scope);
    else sessionStorage.removeItem(audienceSessionKey);
  } catch {
    // Participation remains available in the current page when Web Storage is disabled.
  }
}

const joinFailure = t('Impossible de rejoindre l’activité pour le moment.');
const leaveFailure = t('Impossible de quitter la participation pour le moment.');

export default function AudienceParticipation({ initialCode }: { initialCode: string | null }) {
  const [scope, setScope] = useState(savedScope);
  const [code, setCode] = useState(() => normalizeAudienceCode(initialCode) ?? '');
  const [entering, setEntering] = useState(() => initialCode !== null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  const [invalidCode, setInvalidCode] = useState(false);
  const pending = useRef<AbortController | null>(null);
  const codeInput = useRef<HTMLInputElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const enter = entering || !scope;

  useEffect(() => () => pending.current?.abort(), []);

  useEffect(() => {
    if (initialCode === null) return;
    pending.current?.abort();
    pending.current = null;
    setBusy(false);
    setCode(normalizeAudienceCode(initialCode) ?? '');
    setEntering(true);
    setFailure('');
    setInvalidCode(false);
  }, [initialCode]);

  const focusOnceDrawn = useFocusOnceDrawn();
  function reset() {
    rememberScope(null);
    setScope(null);
    setCode('');
    setEntering(true);
    setFailure('');
    setInvalidCode(false);
    focusOnceDrawn(() => codeInput.current);
  }

  function begin() {
    const request = new AbortController();
    pending.current = request;
    setBusy(true);
    setFailure('');
    return request;
  }

  function finish(request: AbortController) {
    if (pending.current !== request) return;
    pending.current = null;
    if (!request.signal.aborted) setBusy(false);
  }

  async function join(event: FormEvent) {
    event.preventDefault();
    if (pending.current) return;
    const normalized = normalizeAudienceCode(code);
    if (!normalized) {
      setInvalidCode(true);
      setFailure(t('Saisissez les 10 caractères du code de participation.'));
      codeInput.current?.focus();
      return;
    }
    const request = begin();
    try {
      const result = await audienceRequest<{ scope: unknown; activity: unknown }>('/api/audience/join', {
        method: 'POST', body: { code: normalized }, signal: request.signal, fallback: joinFailure,
      });
      if (request.signal.aborted) return;
      if (!isAudienceScope(result.scope) || !result.activity || typeof result.activity !== 'object') throw new Error(joinFailure);
      rememberScope(result.scope);
      setScope(result.scope);
      setCode('');
      setEntering(false);
      title.current?.focus();
    } catch (error) {
      if (request.signal.aborted) return;
      setFailure(error instanceof AudienceHttpError ? error.message : joinFailure);
    } finally {
      finish(request);
    }
  }

  async function leave() {
    if (pending.current || !scope) return;
    const request = begin();
    try {
      await audienceRequest('/api/audience/session', {
        method: 'DELETE', headers: { [audienceSessionHeader]: scope }, signal: request.signal, fallback: leaveFailure,
      });
      if (!request.signal.aborted) reset();
    } catch (error) {
      if (request.signal.aborted) return;
      if (error instanceof AudienceHttpError && error.status === 401) reset();
      else setFailure(error instanceof AudienceHttpError ? error.message : leaveFailure);
    } finally {
      finish(request);
    }
  }

  return <main className="activity-participant audience-participant" aria-labelledby="audience-participation-title">
    <div className="activity-participation-page">
      <header className="activity-participation-header">
        <h1 id="audience-participation-title" ref={title} tabIndex={-1}>{t('Participer sans compte')}</h1>
      </header>
      {enter ? <section className="workshop-card audience-join-card" aria-labelledby="audience-join-title">
        <h2 id="audience-join-title">{t('Rejoindre une activité')}</h2>
        <form className="audience-join-form" noValidate onSubmit={event => void join(event)}>
          <label htmlFor="audience-code">{t('Code de participation')}</label>
          <input id="audience-code" ref={codeInput} className="audience-code" type="text" value={code} maxLength={64}
            autoCapitalize="characters" autoComplete="off" spellCheck={false} required disabled={busy}
            aria-invalid={invalidCode || undefined} aria-describedby={failure ? 'audience-entry-error' : undefined}
            onChange={event => { setCode(event.currentTarget.value); setFailure(''); setInvalidCode(false); }}/>
          {failure && <p id="audience-entry-error" className="workshop-error" role="alert">{failure}</p>}
          <button type="submit" className="button button-primary" disabled={busy}>{busy ? t('Connexion…') : t('Rejoindre l’activité')}</button>
        </form>
        {scope && <button className="workshop-text-button" type="button" disabled={busy} onClick={() => {
          setCode('');
          setFailure('');
          setInvalidCode(false);
          setEntering(false);
        }}>{t('Reprendre la participation')}</button>}
        <LanguageMenu keep={() => {
          const typed = normalizeAudienceCode(code);
          if (typed) keepForReload({ code: typed });
        }}/>
      </section> : <>
        <AudienceActivities scope={scope} ranking={busy ? undefined : ({ contextKey, deadline, collecting }) =>
          <AudienceQuizRanking key={contextKey} scope={scope} deadline={deadline} collecting={collecting}/>}/>
        <div className="audience-participant-actions">
          <button type="button" className="button button-secondary" disabled={busy} onClick={reset}>{t('Saisir un autre code')}</button>
          <button type="button" className="workshop-text-button" disabled={busy} onClick={() => void leave()}>
            {busy ? t('Sortie en cours…') : t('Quitter la participation')}
          </button>
        </div>
        {failure && <p className="workshop-error" role="alert">{failure}</p>}
      </>}
    </div>
  </main>;
}
