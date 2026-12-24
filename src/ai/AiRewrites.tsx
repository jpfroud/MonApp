import { useState, type ReactNode } from 'react';
import { LocateFixed } from 'lucide-react';
import type { AiRewriteDraft } from './ai-kept';
import type { AiRewrite } from './ai-request';

/** Avant et après, objet par objet. On corrige, on écarte, puis tout ce qui reste coché change en une fois. */
export default function AiRewrites({ rewrites, draft, unchanged, blocked, current, show, apply, close, children }: {
  rewrites: readonly AiRewrite[];
  /** Corrections et refus déjà faits, quand la proposition se rouvre. */
  draft?: AiRewriteDraft;
  /** Objets que l’IA laisse tels quels. */
  unchanged: number;
  blocked?: string;
  /** Texte actuel d’un objet, ou rien s’il a quitté le tableau. */
  current: (id: string) => string | undefined;
  show: (id: string, draft: AiRewriteDraft) => void;
  /** Dit pourquoi rien n’a changé, ou rien si les textes ont été remplacés. */
  apply: (rewrites: readonly AiRewrite[]) => string | undefined;
  close: () => void;
  children?: ReactNode;
}) {
  const [texts, setTexts] = useState<ReadonlyMap<string, string>>(() => draft?.texts ?? new Map(rewrites.map(({ id, text }) => [id, text])));
  const [refused, setRefused] = useState<ReadonlySet<string>>(draft?.refused ?? new Set());
  const [problem, setProblem] = useState('');
  const stale = (rewrite: AiRewrite) => current(rewrite.id) !== rewrite.before;
  const kept = rewrites.filter(rewrite => !refused.has(rewrite.id) && !stale(rewrite) && texts.get(rewrite.id)?.trim())
    .map(rewrite => ({ ...rewrite, text: texts.get(rewrite.id)!.trim() })).filter(({ before, text }) => text !== before);

  if (!rewrites.length) return <>
    <p>L’IA ne propose aucun changement.</p>
    {children}
    <div className="ai-panel__actions"><button type="button" className="button button-secondary" onClick={close}>Fermer</button></div>
  </>;
  return <>
    <ul className="ai-panel__groups">{rewrites.map((rewrite, index) => {
      const { id, before } = rewrite;
      const gone = stale(rewrite);
      return <li key={id} className="ai-panel__card">
        <div className="ai-panel__row">
          <label><input type="checkbox" checked={!gone && !refused.has(id)} disabled={gone} aria-label={`Remplacer le texte ${index + 1}`}
            onChange={event => { const next = new Set(refused); if (event.target.checked) next.delete(id); else next.add(id); setRefused(next); }}/>
          <span className="ai-panel__before">{before}</span></label>
          {current(id) !== undefined && <button type="button" className="icon-button" aria-label={`Montrer l’objet ${index + 1} sur le tableau`} onClick={() => show(id, { texts, refused })}><LocateFixed size={14} aria-hidden="true"/></button>}
        </div>
        {gone ? <p className="field-hint">Ce texte a changé depuis la demande : il reste tel quel.</p>
          : <textarea className="ai-panel__after" aria-label={`Nouveau texte ${index + 1}, modifiable`} rows={Math.min(6, Math.max(2, Math.ceil((texts.get(id)?.length ?? 0) / 34)))} maxLength={8000}
            value={texts.get(id)} disabled={refused.has(id)} onChange={event => setTexts(new Map(texts).set(id, event.target.value))}/>}
      </li>;
    })}</ul>
    {unchanged > 0 && <p className="field-hint">{unchanged > 1 ? `${unchanged} autres textes restent tels quels.` : 'Un autre texte reste tel quel.'}</p>}
    {children}
    {(problem || blocked) && <p className="ai-panel__problem" role="alert">{problem || blocked}</p>}
    <div className="ai-panel__actions">
      <button type="button" className="button button-primary" disabled={Boolean(blocked) || !kept.length}
        onClick={() => { const refusal = apply(kept); if (refusal) setProblem(refusal); else close(); }}>
        {kept.length > 1 ? `Remplacer ${kept.length} textes` : 'Remplacer le texte'}</button>
      <button type="button" className="button button-secondary" onClick={close}>Ne rien changer</button>
    </div>
  </>;
}
