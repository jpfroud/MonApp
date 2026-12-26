import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Copy, LayoutGrid, SendHorizontal, Sparkles, StickyNote, X } from 'lucide-react';
import { BoardReading, useBoardNotice } from './AiBoardNotice';
import type { AiExchange as Exchange, AiKept } from './ai-kept';
import { summaryText } from './ai-request';
import { useAiRequest } from './use-ai-request';
import { t } from '../i18n/text.ts';

/** Questions et réponses sur le tableau. Chaque passage renvoie aux objets dont il vient ; rien ne se garde une fois le tableau quitté. */
export default function AiQuestions({ kept, chooser, label, boardId, accountId, blocked, scope, excerpt, show, copy, place }: {
  kept: AiKept; chooser: ReactNode; label?: string; boardId: string; accountId: string; blocked?: string;
  scope: () => string | undefined; excerpt: (id: string) => string | undefined; show: (id: string) => void; copy?: (text: string) => void;
  /** Absent si l’animation a retiré l’outil Texte. */
  place?: (text: string) => boolean;
}) {
  const { state, ask, stop, reset } = useAiRequest({ boardId, accountId, scope, blocked });
  const notice = useBoardNotice(accountId, label);
  const [question, setQuestion] = useState('');
  const [thread, setThread] = useState<Exchange[]>(kept.thread ?? []);
  const [choosing, setChoosing] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const end = useRef<HTMLDivElement>(null);
  const asking = state.kind === 'asking';
  useEffect(() => { if (thread.length || asking) end.current?.scrollIntoView({ block: 'nearest' }); }, [thread.length, asking]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const asked = question.trim();
    if (!asked || blocked || asking) return;
    notice.accept();
    setChoosing(false);
    field.current?.focus({ preventScroll: true });
    const answer = await ask({ feature: 'question', prompt: asked });
    if (!answer) return;
    kept.thread = [...thread, { question: asked, answer }].slice(-20);
    kept.last = 'question';
    setThread(kept.thread);
    setQuestion('');
    reset();
  }

  return <div className="ai-panel" aria-busy={asking || undefined}>
    {!thread.length && !asking || choosing ? chooser
      : <button type="button" className="ai-panel__quiet ai-panel__back" disabled={asking} onClick={() => setChoosing(true)}><LayoutGrid size={14} aria-hidden="true"/>{t('Autres fonctions')}</button>}
    {thread.length > 0 && <ol className="ai-panel__thread" aria-label={t('Questions et réponses')}>{thread.map((exchange, index) => <li key={index}><Reply {...exchange} excerpt={excerpt} show={show} copy={copy} place={blocked ? undefined : place}/></li>)}</ol>}
    <p className="sr-only" role="status">{!asking && thread.length ? t('Réponse prête.') : ''}</p>
    {asking && <>
      <p className="ai-panel__asked"><strong>{question}</strong></p>
      <p className="ai-panel__lead" role="status"><Sparkles size={16} className="ai-panel__spark" aria-hidden="true"/>{state.progress ?? t('L’IA lit le tableau…')}</p>
      {state.text && <p className="ai-panel__draft" aria-hidden="true">{state.text}</p>}
    </>}
    {state.kind === 'failed' && <p className="ai-panel__problem" role="alert">{state.message}</p>}
    <form className="ai-panel__ask" onSubmit={event => void submit(event)}>
      <label className="ai-panel__prompt">{thread.length ? t('Autre question') : t('Votre question')}
        <textarea ref={field} rows={3} maxLength={2000} value={question} readOnly={asking} placeholder={t('Par exemple : qu’avons-nous dit du budget\u00a0?')} onChange={event => setQuestion(event.target.value)}
          onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); event.currentTarget.form?.requestSubmit(); } }}/>
      </label>
      {thread.length > 0 && <p className="field-hint">{t('Chaque question se comprend seule : l’IA ne relit pas les précédentes.')}</p>}
      {notice.shown}
      {blocked && <p className="ai-panel__problem" role="alert">{blocked}</p>}
      <div className="ai-panel__actions">
        {asking ? <button type="button" className="button button-secondary" onClick={() => { stop(); field.current?.focus(); }}><X size={15} aria-hidden="true"/>{t('Annuler')}</button>
          : <button className="button button-primary" disabled={Boolean(blocked) || !question.trim()}><SendHorizontal size={15} aria-hidden="true"/>{t('Demander')}</button>}
      </div>
    </form>
    <div ref={end}/>
  </div>;
}

function Reply({ question, answer, excerpt, show, copy, place }: Exchange & { excerpt: (id: string) => string | undefined; show: (id: string) => void; copy?: (text: string) => void; place?: (text: string) => boolean }) {
  const passages = answer.passages ?? [];
  const cited = [...new Set(passages.flatMap(({ sources }) => sources))].filter(id => excerpt(id) !== undefined);
  return <>
    <p className="ai-panel__asked"><strong>{question}</strong></p>
    {passages.map(({ kind, text, sources }, index) => <p key={index} className={`ai-panel__passage${kind === 'point' ? ' ai-panel__passage--point' : ''}`}>{text}
      {sources.filter(id => cited.includes(id)).map(id => <button key={id} type="button" className="ai-panel__cite" title={excerpt(id)} aria-label={t('{number}, montrer « {excerpt} » sur le tableau', { number: cited.indexOf(id) + 1, excerpt: excerpt(id) ?? '' })} onClick={() => show(id)}>{cited.indexOf(id) + 1}</button>)}</p>)}
    {!passages.length ? <p>{t('Rien de ce qui a été lu ne répond à cette question.')}</p>
      : !cited.length && <p className="field-hint">{t('Cette réponse ne cite aucun objet : à vérifier de près.')}</p>}
    <BoardReading answer={answer} ranked/>
    {passages.length > 0 && <div className="ai-panel__refine">
      {place && <button type="button" className="ai-panel__quiet" onClick={() => place(summaryText(passages))}><StickyNote size={14} aria-hidden="true"/>{t('Poser')}</button>}
      {copy && <button type="button" className="ai-panel__quiet" onClick={() => copy(summaryText(passages))}><Copy size={14} aria-hidden="true"/>{t('Copier')}</button>}
    </div>}
  </>;
}
