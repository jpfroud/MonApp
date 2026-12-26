import { useState, type ReactNode, type RefObject } from 'react';
import { ChevronDown, Copy, RefreshCw, Sparkles, X } from 'lucide-react';
import { BoardReading, useBoardNotice } from './AiBoardNotice';
import { Source } from './AiSource';
import type { AiKept, AiReportDraft as Draft } from './ai-kept';
import type { AiAnswer } from './ai-request';
import { useAiRequest } from './use-ai-request';
import { plural, t } from '../i18n/text.ts';

export type AiReportSection = { title: string; text: string };

/** Les votes viennent du tableau, pas du modèle : leurs totaux sont exacts. */
function drafts({ report, votes = [] }: AiAnswer, excerpt: (id: string) => string | undefined): Draft[] {
  const points = (title: string, list: { text: string; sources: string[] }[] = []) => ({ title, text: list.map(({ text }) => `• ${text}`).join('\n'), sources: [...new Set(list.flatMap(({ sources }) => sources))] });
  const counted = votes.map(({ name, results }) => `${name}\n${results.flatMap(({ id, count: voices }) => { const text = excerpt(id); return text === undefined ? [] : [plural(voices, '• {text} : {voices} voix', '• {text} : {voices} voix', { text, voices })]; }).join('\n')}`);
  return [points(t('Synthèse'), report?.summary), points(t('Décisions'), report?.decisions), points(t('Actions'), report?.actions),
    ...(votes.length ? [{ title: t('Votes'), text: counted.join('\n\n'), sources: votes.flatMap(({ results }) => results.map(({ id }) => id)) }] : [])];
}

/** Le compte rendu d’un atelier : quatre parties à relire, à corriger, puis à poser d’un geste. */
export default function AiReport({ kept, chooser, label, boardId, accountId, heading, blocked, scope, excerpt, show, copy, pose, close }: {
  kept: AiKept; chooser: ReactNode; label?: string; boardId: string; accountId: string; heading: RefObject<HTMLHeadingElement | null>; blocked?: string;
  scope: () => string | undefined; excerpt: (id: string) => string | undefined; show: (id: string) => void; copy?: (text: string) => void;
  /** Pose les parties en une étape ; refuse en disant pourquoi. Absent si l’animation a retiré l’outil nécessaire. */
  pose?: (sections: AiReportSection[]) => Promise<void>;
  close: () => void;
}) {
  const { state, ask, stop, reset } = useAiRequest({ boardId, accountId, scope, blocked, known: kept.report?.answer });
  const notice = useBoardNotice(accountId, label);
  const [sections, setSections] = useState<Draft[]>(kept.report?.sections ?? []);
  function keep(answer: AiAnswer, next: Draft[]) {
    kept.report = { answer, sections: next };
    kept.last = 'report';
    setSections(next);
  }
  function leave() {
    delete kept.report;
    close();
  }
  const [placing, setPlacing] = useState(false);
  const [problem, setProblem] = useState('');
  const focusHeading = () => heading.current?.focus({ preventScroll: true });
  async function send() {
    notice.accept();
    setProblem('');
    focusHeading();
    const answer = await ask({ feature: 'report' });
    if (answer) keep(answer, drafts(answer, excerpt));
  }
  const filled = sections.map(({ title, text }) => ({ title, text: text.trim() })).filter(({ text }) => text);
  async function place() {
    setPlacing(true);
    setProblem('');
    try {
      await pose!(filled);
      leave();
    } catch (error) {
      setProblem(error instanceof Error && error.message || t('Le compte rendu n’a pas pu être posé. Réessayez.'));
      setPlacing(false);
    }
  }

  if (state.kind === 'idle') return <div className="ai-panel">
    {chooser}
    <p>{t('Une synthèse, les décisions, les actions et le résultat des votes, à relire avant de les poser.')}</p>
    {notice.shown}
    {blocked && <p className="ai-panel__problem" role="alert">{blocked}</p>}
    <div className="ai-panel__actions"><button type="button" className="button button-primary" disabled={Boolean(blocked)} onClick={() => void send()}><Sparkles size={15} aria-hidden="true"/>{t('Faire le compte rendu')}</button></div>
  </div>;
  if (state.kind === 'asking') return <div className="ai-panel" aria-busy="true">
    <p className="ai-panel__lead" role="status"><Sparkles size={16} className="ai-panel__spark" aria-hidden="true"/>{state.progress ?? t('L’IA lit le tableau…')}</p>
    <div className="ai-panel__actions"><button type="button" className="button button-secondary" onClick={() => { stop(); focusHeading(); }}><X size={15} aria-hidden="true"/>{t('Annuler')}</button></div>
  </div>;
  if (state.kind === 'failed') return <div className="ai-panel">
    <p role="alert">{state.message}</p>
    <div className="ai-panel__actions">
      <button type="button" className="button button-primary" disabled={Boolean(blocked)} onClick={() => void send()}><RefreshCw size={15} aria-hidden="true"/>{t('Réessayer')}</button>
      <button type="button" className="button button-secondary" onClick={() => { reset(); focusHeading(); }}>{t('Retour')}</button>
    </div>
    {blocked && <p className="field-hint">{blocked}</p>}
  </div>;

  const { answer } = state;
  const { report } = answer;
  const unsourced = report ? Object.values(report).flat().filter(({ sources }) => !sources.length).length : 0;
  return <div className="ai-panel">
    <p className="sr-only" role="status">{t('Compte rendu prêt.')}</p>
    <p className="ai-panel__origin"><Sparkles size={14} aria-hidden="true"/>{t('Proposé par l’IA, à vérifier')}</p>
    {sections.map(({ title, text, sources }, index) => {
      const shown = sources.flatMap(id => { const found = excerpt(id); return found === undefined ? [] : [{ id, found }]; });
      return <section key={title} className="ai-panel__section" aria-label={title}>
        <h3>{title}</h3>
        <textarea className="ai-panel__after" aria-label={t('{title}, modifiable', { title })} rows={Math.min(12, Math.max(2, text.split('\n').reduce((lines, line) => lines + Math.ceil((line.length + 1) / 42), 0)))} maxLength={8000}
          value={text} placeholder={t('Rien de relevé. Cette partie ne sera pas posée.')} onChange={event => keep(answer, sections.map((other, at) => at === index ? { ...other, text: event.target.value } : other))}/>
        {shown.length > 0 && <details className="ai-panel__group"><summary><ChevronDown size={15} aria-hidden="true"/><span>{plural(shown.length, '{count} objet cité', '{count} objets cités', { count: shown.length })}</span></summary>
          <ul>{shown.map(({ id, found }) => <li key={id}><Source id={id} text={found} show={show}/></li>)}</ul></details>}
      </section>;
    })}
    {unsourced > 0 && <p className="field-hint">{plural(unsourced, 'Un point ne cite aucun objet : à vérifier de près.', '{unsourced} points ne citent aucun objet : à vérifier de près.', { unsourced })}</p>}
    <BoardReading answer={state.answer}/>
    <div className="ai-panel__refine" role="group" aria-label={t('Affiner le compte rendu')}>
      <button type="button" className="ai-panel__quiet" disabled={Boolean(blocked) || placing} onClick={() => void send()}><RefreshCw size={14} aria-hidden="true"/>{t('Refaire')}</button>
      {copy && <button type="button" className="ai-panel__quiet" disabled={!filled.length} onClick={() => copy(filled.map(({ title, text }) => `${title}\n${text}`).join('\n\n'))}><Copy size={14} aria-hidden="true"/>{t('Copier')}</button>}
    </div>
    {(problem || blocked) && <p className="ai-panel__problem" role="alert">{problem || blocked}</p>}
    <div className="ai-panel__actions">
      {pose && <button type="button" className="button button-primary" disabled={Boolean(blocked) || placing || !filled.length} onClick={() => void place()}>{placing ? t('Pose en cours…') : t('Poser sur le tableau')}</button>}
      <button type="button" className="button button-secondary" disabled={placing} onClick={leave}>{pose ? t('Ne rien poser') : t('Fermer')}</button>
    </div>
  </div>;
}
