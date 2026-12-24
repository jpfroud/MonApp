import { useEffect, useRef, useState, type RefObject } from 'react';
import { ChevronDown, Copy, LocateFixed, Minus, Plus, RefreshCw, Sparkles, X } from 'lucide-react';
import { aiNoticeRead, aiUnreachable, askAi, rememberAiNotice, summaryText, type AiAnswer, type AiGroup, type AiSelectionFeature } from './ai-request';
import './ai-panel.css';

export type AiAsk = { feature: AiSelectionFeature; ids: readonly string[]; token: number };
type Options = { length?: 'normal' | 'shorter' | 'longer'; groups?: number };
type State = { kind: 'notice' } | { kind: 'asking'; text: string } | { kind: 'failed'; message: string } | { kind: 'ready'; answer: AiAnswer };

const waiting: Record<AiSelectionFeature, string> = { summary: 'L’IA lit la sélection…', themes: 'L’IA cherche les thèmes…', tone: 'L’IA lit le ton des post-it…' };
const names: Record<AiSelectionFeature, string> = { summary: 'Résumé', themes: 'Regroupement par thème', tone: 'Regroupement par ton' };
const count = (total: number, one: string, many: string) => `${total} ${total > 1 ? many : one}`;
const stay = -1;

/** Une proposition de l’IA sur la sélection : on la lit, on la corrige, puis on la pose ou on la laisse. Rien n’entre seul sur le tableau. */
export default function AiPanel({ ask, label, boardId, accountId, heading, blocked, scope, excerpt, show, place, group, copy, close }: {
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
  place: (text: string) => boolean;
  group: (feature: AiSelectionFeature, groups: { title: string; noteIds: string[] }[]) => Promise<void>;
  copy?: (text: string) => void;
  close: () => void;
}) {
  const { feature, ids } = ask;
  const [state, setState] = useState<State>(() => aiNoticeRead(accountId, label) ? { kind: 'asking', text: '' } : { kind: 'notice' });
  const [options, setOptions] = useState<Options>({});
  const [text, setText] = useState('');
  const [groups, setGroups] = useState<AiGroup[]>([]);
  const [problem, setProblem] = useState('');
  const [placing, setPlacing] = useState(false);
  const request = useRef<AbortController>(undefined);
  const first = useRef(state.kind);

  async function send(next: Options) {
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
    void send({});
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
      <button type="button" className="button button-primary" disabled={Boolean(blocked)} onClick={accept}>Envoyer</button>
      <button type="button" className="button button-secondary" onClick={close}>Annuler</button>
    </div>
    <p className="field-hint">Ce message ne s’affiche qu’une fois.</p>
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
    answer.cut && 'La réponse s’est arrêtée avant la fin.'].filter(Boolean);
  const again = <button type="button" className="ai-panel__quiet" disabled={Boolean(blocked) || placing} onClick={() => void send(options)}><RefreshCw size={14} aria-hidden="true"/>Refaire</button>;
  const cited = [...new Set(answer.passages?.flatMap(({ sources }) => sources))].filter(id => excerpt(id) !== undefined);

  return <div className="ai-panel">
    <p className="sr-only" role="status">{feature === 'summary' ? 'Résumé prêt.' : `${count(groups.length, 'groupe proposé', 'groupes proposés')}.`}</p>
    <p className="ai-panel__origin"><Sparkles size={14} aria-hidden="true"/>Proposé par l’IA, à vérifier</p>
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
    {remarks.map(remark => <p key={String(remark)} className="field-hint">{remark}</p>)}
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

function Source({ id, text, show }: { id: string; text: string; show: (id: string) => void }) {
  return <button type="button" className="ai-panel__source" onClick={() => show(id)} aria-label={`Montrer « ${text} » sur le tableau`}>
    <span>{text}</span><LocateFixed size={14} aria-hidden="true"/></button>;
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
