import { useEffect, useRef, useState, type RefObject } from 'react';
import { ChevronDown, Copy, Minus, Plus, RefreshCw, Sparkles, X } from 'lucide-react';
import AiRewrites from './AiRewrites';
import { Source } from './AiSource';
import type { AiKept, AiOptions, AiRewriteDraft } from './ai-kept';
import { aiLanguages, aiNoticeRead, aiUnreachable, askAi, lastAiLanguage, rememberAiLanguage, rememberAiNotice, summaryText, type AiAnswer, type AiLanguage, type AiRewrite, type AiGroup, type AiSelectionFeature } from './ai-request';
import './ai-panel.css';

export type AiAsk = { feature: AiSelectionFeature; ids: readonly string[]; token: number; /** Seule zone choisie : un titre peut devenir le sien. */ frameId?: string };
type State = { kind: 'notice' } | { kind: 'choose' } | { kind: 'asking'; text: string } | { kind: 'failed'; message: string } | { kind: 'ready'; answer: AiAnswer };

const waiting: Record<AiSelectionFeature, string> = { summary: 'L’IA lit la sélection…', themes: 'L’IA cherche les thèmes…', tone: 'L’IA lit le ton des post-it…',
  title: 'L’IA cherche un titre…', correct: 'L’IA relit les textes…', rewrite: 'L’IA réécrit les textes…', shorten: 'L’IA raccourcit les textes…', translate: 'L’IA traduit les textes…' };
const names: Record<AiSelectionFeature, string> = { summary: 'Résumé', themes: 'Regroupement par thème', tone: 'Regroupement par ton',
  title: 'Titre', correct: 'Correction', rewrite: 'Réécriture', shorten: 'Version courte', translate: 'Traduction' };
const count = (total: number, one: string, many: string) => `${total} ${total > 1 ? many : one}`;
const stay = -1;

/** Une proposition de l’IA sur la sélection : on la lit, on la corrige, puis on la pose ou on la laisse. Rien n’entre seul sur le tableau. */
export default function AiPanel({ memory, ask, label, boardId, accountId, heading, blocked, scope, excerpt, show: showOnBoard, place, group, current, rewrite, copy, close: closePanel }: {
  /** Au téléphone, montrer un objet ferme le volet : la proposition s’y garde pour se rouvrir. */
  memory: AiKept;
  ask: AiAsk;
  label?: string;
  boardId: string;
  accountId: string;
  heading: RefObject<HTMLHeadingElement | null>;
  /** Pourquoi rien ne peut être demandé ni posé pour l’instant. */
  blocked?: string;
  scope: () => string | undefined;
  /** Texte d’un objet, ou rien s’il a quitté le tableau. */
  excerpt: (id: string) => string | undefined;
  show: (id: string) => void;
  /** Faux si l’objet n’a pas pu être posé ; le tableau a déjà dit pourquoi. */
  place: (text: string, title?: boolean) => boolean;
  /** Texte exact d’un objet, ou rien s’il a quitté le tableau. */
  current: (id: string) => string | undefined;
  /** Remplace les textes en une fois, ou dit pourquoi rien n’a changé. */
  rewrite: (rewrites: readonly AiRewrite[]) => string | undefined;
  group: (feature: AiSelectionFeature, groups: { title: string; noteIds: string[] }[]) => Promise<void>;
  copy?: (text: string) => void;
  close: () => void;
}) {
  const { feature, ids } = ask;
  const [kept] = useState(() => memory.proposal?.ask === ask ? memory.proposal : undefined);
  const [state, setState] = useState<State>(() => kept ? { kind: 'ready', answer: kept.answer } : !aiNoticeRead(accountId, label) ? { kind: 'notice' } : feature === 'translate' ? { kind: 'choose' } : { kind: 'asking', text: '' });
  const [language, setLanguage] = useState(lastAiLanguage);
  const [options, setOptions] = useState<AiOptions>(kept?.options ?? {});
  const [text, setText] = useState(kept?.text ?? '');
  const [groups, setGroups] = useState<AiGroup[]>(kept?.groups ?? []);
  const [problem, setProblem] = useState('');
  const [placing, setPlacing] = useState(false);
  const request = useRef<AbortController>(undefined);
  const first = useRef(state.kind);

  function show(id: string, rewrites?: AiRewriteDraft) {
    if (state.kind === 'ready') memory.proposal = { ask, answer: state.answer, options, text, groups, rewrites };
    showOnBoard(id);
  }
  function close() {
    delete memory.proposal;
    closePanel();
  }

  async function send(next: AiOptions) {
    delete memory.proposal;
    request.current?.abort();
    const { signal } = request.current = new AbortController();
    setOptions(next);
    setProblem('');
    setState({ kind: 'asking', text: '' });
    try {
      const draftScope = scope();
      if (!draftScope) throw new Error(blocked);
      const answer = await askAi({ boardId, accountId, draftScope, feature, objectIds: ids, options: next, signal,
        onText: written => { if (!signal.aborted) setState({ kind: 'asking', text: written }); } });
      if (signal.aborted) return;
      setText(summaryText(answer.passages ?? []));
      setGroups(answer.groups ?? []);
      if (answer.titles) setText(answer.titles[0]);
      setState({ kind: 'ready', answer });
    } catch (error) {
      if (!signal.aborted) setState({ kind: 'failed', message: error instanceof Error && error.message || aiUnreachable });
    }
  }
  const latest = useRef(send);
  latest.current = send;
  useEffect(() => {
    if (first.current === 'asking') void latest.current({});
    // Refermer le volet arrête la demande, jusqu’au modèle.
    return () => request.current?.abort();
  }, []);
  useEffect(() => { heading.current?.focus({ preventScroll: true }); }, [heading]);

  function stop() {
    request.current?.abort();
    setState({ kind: 'failed', message: 'Demande annulée. Rien n’a changé sur le tableau.' });
    heading.current?.focus({ preventScroll: true });
  }
  function accept() {
    rememberAiNotice(accountId, label);
    heading.current?.focus({ preventScroll: true });
    if (feature === 'translate') setState({ kind: 'choose' });
    else void send({});
  }
  function translate() {
    rememberAiLanguage(language);
    heading.current?.focus({ preventScroll: true });
    void send({ language });
  }
  const move = (id: string, target: number) => setGroups(current => current.map((item, at) => {
    const kept = item.ids.filter(other => other !== id);
    return { ...item, ids: at === target ? [...kept, id] : kept };
  }));
  const filled = groups.map(({ title, ids: members }) => ({ title: title.trim(), noteIds: members.filter(id => excerpt(id) !== undefined) })).filter(({ noteIds }) => noteIds.length);
  const placed = filled.reduce((total, { noteIds }) => total + noteIds.length, 0);
  async function applyGroups() {
    setPlacing(true);
    setProblem('');
    try {
      await group(feature, filled);
      close();
    } catch (error) {
      setProblem(error instanceof Error && error.message || 'Le regroupement n’a pas pu être posé. Réessayez.');
      setPlacing(false);
    }
  }

  if (state.kind === 'notice') return <div className="ai-panel">
    <p className="ai-panel__lead"><Sparkles size={16} aria-hidden="true"/>{names[feature]} de {count(ids.length, 'objet', 'objets')}</p>
    <p>Le texte des objets choisis va partir vers {label ? <>l’IA « {label} », choisie par votre organisation</> : 'l’IA choisie par votre organisation'}.</p>
    <ul className="ai-panel__facts">
      <li>Seul le texte de la sélection part : ni les auteurs, ni les commentaires, ni le reste du tableau. Un nom écrit dans un texte part avec lui.</li>
      <li>Canevif ne garde ni la demande ni la réponse dans ses journaux.</li>
      <li>L’IA propose et peut se tromper. Rien n’entre sur le tableau sans votre accord.</li>
    </ul>
    {blocked && <p className="ai-panel__problem" role="alert">{blocked}</p>}
    <div className="ai-panel__actions">
      <button type="button" className="button button-primary" disabled={Boolean(blocked)} onClick={accept}>{feature === 'translate' ? 'Continuer' : 'Envoyer'}</button>
      <button type="button" className="button button-secondary" onClick={close}>Annuler</button>
    </div>
    <p className="field-hint">Ce message ne s’affiche qu’une fois.</p>
  </div>;

  const languageChoice = <label className="ai-panel__language">Traduire en
    <select value={language} onChange={event => setLanguage(event.target.value as AiLanguage)}>{Object.entries(aiLanguages).map(([code, name]) => <option key={code} value={code}>{name}</option>)}</select></label>;
  if (state.kind === 'choose') return <div className="ai-panel">
    <p className="ai-panel__lead"><Sparkles size={16} aria-hidden="true"/>{names[feature]} de {count(ids.length, 'texte', 'textes')}</p>
    {languageChoice}
    {blocked && <p className="ai-panel__problem" role="alert">{blocked}</p>}
    <div className="ai-panel__actions">
      <button type="button" className="button button-primary" disabled={Boolean(blocked)} onClick={translate}>Traduire</button>
      <button type="button" className="button button-secondary" onClick={close}>Annuler</button>
    </div>
  </div>;

  if (state.kind === 'asking') return <div className="ai-panel" aria-busy="true">
    <p className="ai-panel__lead" role="status"><Sparkles size={16} className="ai-panel__spark" aria-hidden="true"/>{waiting[feature]}</p>
    {state.text && <p className="ai-panel__draft" aria-hidden="true">{state.text}</p>}
    <div className="ai-panel__actions"><button type="button" className="button button-secondary" onClick={stop}><X size={15} aria-hidden="true"/>Annuler</button></div>
  </div>;

  if (state.kind === 'failed') return <div className="ai-panel">
    <p role="alert">{state.message}</p>
    <div className="ai-panel__actions">
      <button type="button" className="button button-primary" disabled={Boolean(blocked)} onClick={() => void send(options)}><RefreshCw size={15} aria-hidden="true"/>Réessayer</button>
      <button type="button" className="button button-secondary" onClick={close}>Fermer</button>
    </div>
    {blocked && <p className="field-hint">{blocked}</p>}
  </div>;

  const { answer } = state;
  const remarks = [answer.skipped && `${count(answer.skipped, 'objet n’a pas été envoyé', 'objets n’ont pas été envoyés')} : sans texte, masqué ou venu d’un autre tableau.`,
    answer.shortened && `${count(answer.shortened, 'texte trop long a été raccourci', 'textes trop longs ont été raccourcis')} avant l’envoi.`,
    answer.missing && `${count(answer.missing, 'texte n’a pas été rendu et reste tel quel', 'textes n’ont pas été rendus et restent tels quels')}.`,
    answer.cut && 'La réponse s’est arrêtée avant la fin.'].filter(Boolean);
  const again = <button type="button" className="ai-panel__quiet" disabled={Boolean(blocked) || placing} onClick={() => void send(options)}><RefreshCw size={14} aria-hidden="true"/>Refaire</button>;
  const cited = [...new Set(answer.passages?.flatMap(({ sources }) => sources))].filter(id => excerpt(id) !== undefined);

  const notes = remarks.map(remark => <p key={String(remark)} className="field-hint">{remark}</p>);
  const origin = <p className="ai-panel__origin"><Sparkles size={14} aria-hidden="true"/>Proposé par l’IA, à vérifier</p>;
  if (answer.rewrites) return <div className="ai-panel">
    <p className="sr-only" role="status">{count(answer.rewrites.length, 'texte proposé', 'textes proposés')}.</p>
    {origin}
    <AiRewrites rewrites={answer.rewrites} draft={answer === kept?.answer ? kept.rewrites : undefined} unchanged={answer.unchanged ?? 0} blocked={blocked} current={current} show={show} apply={rewrite} close={close}>
      <div className="ai-panel__refine" role="group" aria-label="Refaire la demande">
        {feature === 'translate' ? <>{languageChoice}<button type="button" className="ai-panel__quiet" disabled={Boolean(blocked)} onClick={translate}><RefreshCw size={14} aria-hidden="true"/>Traduire de nouveau</button></> : again}
      </div>
      {notes}
    </AiRewrites>
  </div>;
  if (answer.titles) {
    const frame = ask.frameId === undefined ? undefined : current(ask.frameId);
    return <div className="ai-panel">
      <p className="sr-only" role="status">{count(answer.titles.length, 'titre proposé', 'titres proposés')}.</p>
      {origin}
      <div className="ai-panel__titles" role="group" aria-label="Titres proposés">{answer.titles.map(title => <button key={title} type="button" className="ai-panel__source" aria-pressed={text === title} onClick={() => setText(title)}><span>{title}</span></button>)}</div>
      <input className="ai-panel__title" type="text" aria-label="Titre choisi, modifiable" value={text} maxLength={80} onChange={event => setText(event.target.value)}/>
      <div className="ai-panel__refine">{again}</div>
      {notes}
      {(problem || blocked) && <p className="ai-panel__problem" role="alert">{problem || blocked}</p>}
      <div className="ai-panel__actions">
        {frame !== undefined && <button type="button" className="button button-primary" disabled={Boolean(blocked) || !text.trim() || text.trim() === frame}
          onClick={() => { const refusal = rewrite([{ id: ask.frameId!, before: frame, text: text.trim() }]); if (refusal) setProblem(refusal); else close(); }}>Nommer la zone</button>}
        <button type="button" className={`button ${frame === undefined ? 'button-primary' : 'button-secondary'}`} disabled={Boolean(blocked) || !text.trim()} onClick={() => { if (place(text.trim(), true)) close(); }}>Poser sur le tableau</button>
        <button type="button" className="button button-secondary" onClick={close}>Ne rien poser</button>
      </div>
    </div>;
  }

  return <div className="ai-panel">
    <p className="sr-only" role="status">{feature === 'summary' ? 'Résumé prêt.' : `${count(groups.length, 'groupe proposé', 'groupes proposés')}.`}</p>
    {origin}
    {feature === 'summary' ? <>
      <textarea className="ai-panel__text" aria-label="Résumé proposé, modifiable" value={text} maxLength={8000} onChange={event => setText(event.target.value)}/>
      <div className="ai-panel__refine" role="group" aria-label="Affiner le résumé">
        <button type="button" className="ai-panel__quiet" disabled={Boolean(blocked)} onClick={() => void send({ length: 'shorter' })}><Minus size={14} aria-hidden="true"/>Plus court</button>
        <button type="button" className="ai-panel__quiet" disabled={Boolean(blocked)} onClick={() => void send({ length: 'longer' })}><Plus size={14} aria-hidden="true"/>Plus long</button>
        {again}
        {copy && <button type="button" className="ai-panel__quiet" onClick={() => copy(text)}><Copy size={14} aria-hidden="true"/>Copier</button>}
      </div>
      {cited.length > 0 && <details className="ai-panel__group">
        <summary><ChevronDown size={15} aria-hidden="true"/><span>{count(cited.length, 'objet cité', 'objets cités')}</span></summary>
        <ul>{cited.map(id => <li key={id}><Source id={id} text={excerpt(id)!} show={show}/></li>)}</ul>
      </details>}
    </> : <>
      <ul className="ai-panel__groups">{groups.map((item, index) => <li key={index}><Group group={item} index={index} groups={groups} fixed={feature === 'tone'} excerpt={excerpt} show={show} move={move}
        rename={title => setGroups(current => current.map((other, at) => at === index ? { ...other, title } : other))}/></li>)}</ul>
      {ids.length > placed && <p className="field-hint">{count(ids.length - placed, 'post-it restera à sa place', 'post-it resteront à leur place')}.</p>}
      <div className="ai-panel__refine" role="group" aria-label="Affiner le regroupement">
        {feature === 'themes' && <>
          <button type="button" className="ai-panel__quiet" disabled={Boolean(blocked) || placing || groups.length < 3} onClick={() => void send({ groups: groups.length - 1 })}><Minus size={14} aria-hidden="true"/>Moins de groupes</button>
          <button type="button" className="ai-panel__quiet" disabled={Boolean(blocked) || placing || groups.length > 11} onClick={() => void send({ groups: groups.length + 1 })}><Plus size={14} aria-hidden="true"/>Plus de groupes</button>
        </>}
        {again}
      </div>
    </>}
    {notes}
    {(problem || blocked) && <p className="ai-panel__problem" role="alert">{problem || blocked}</p>}
    <div className="ai-panel__actions">
      {feature === 'summary'
        ? <button type="button" className="button button-primary" disabled={Boolean(blocked) || !text.trim()} onClick={() => { if (place(text.trim())) close(); }}>Poser sur le tableau</button>
        : <button type="button" className="button button-primary" disabled={Boolean(blocked) || placing || placed < 2 || filled.some(({ title }) => !title)} onClick={() => void applyGroups()}>
          {placing ? 'Regroupement…' : 'Regrouper sur le tableau'}</button>}
      <button type="button" className="button button-secondary" disabled={placing} onClick={close}>Ne rien poser</button>
    </div>
  </div>;
}

function Group({ group: { title, ids }, index, groups, fixed, excerpt, show, move, rename }: {
  group: AiGroup; index: number; groups: readonly AiGroup[]; fixed: boolean; excerpt: (id: string) => string | undefined; show: (id: string) => void;
  move: (id: string, target: number) => void; rename: (title: string) => void;
}) {
  const members = ids.flatMap(id => { const text = excerpt(id); return text === undefined ? [] : [{ id, text }]; });
  return <div className="ai-panel__card">
    {fixed ? <strong>{title}</strong> : <input type="text" value={title} maxLength={80} aria-label={`Titre du groupe ${index + 1}`} onChange={event => rename(event.target.value)}/>}
    <details className="ai-panel__group">
      <summary><ChevronDown size={15} aria-hidden="true"/><span>{count(members.length, 'post-it', 'post-it')}</span></summary>
      <ul>{members.map(({ id, text }) => <li key={id}>
        <Source id={id} text={text} show={show}/>
        <select value={index} aria-label={`Groupe de « ${text} »`} onChange={event => move(id, Number(event.target.value))}>
          {groups.map((other, at) => <option key={at} value={at}>{other.title || `Groupe ${at + 1}`}</option>)}
          <option value={stay}>Laisser à sa place</option>
        </select>
      </li>)}</ul>
    </details>
  </div>;
}
