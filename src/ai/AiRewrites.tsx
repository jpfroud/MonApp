import { useEffect, useState, type ReactNode } from 'react';
import { LocateFixed } from 'lucide-react';
import type { AiRewriteDraft } from './ai-kept';
import type { AiRewrite } from './ai-request';
import { plural, t } from '../i18n/text.ts';

/** Avant et après, objet par objet. On corrige, on écarte, puis tout ce qui reste coché change en une fois. */
export default function AiRewrites({ rewrites, draft, unchanged, blocked, current, show, keep, apply, close, children }: {
  rewrites: readonly AiRewrite[];
  /** Corrections et refus déjà faits, quand la proposition se rouvre. */
  draft?: AiRewriteDraft;
  /** Objets que l’IA laisse tels quels. */
  unchanged: number;
  blocked?: string;
  /** Texte actuel d’un objet, ou rien s’il a quitté le tableau. */
  current: (id: string) => string | undefined;
  show: (id: string, draft: AiRewriteDraft) => void;
  /** Suit chaque correction, pour une proposition qui peut se rouvrir. */
  keep: (draft: AiRewriteDraft) => void;
  /** Dit pourquoi rien n’a changé, ou rien si les textes ont été remplacés. */
  apply: (rewrites: readonly AiRewrite[]) => string | undefined;
  close: () => void;
  children?: ReactNode;
}) {
  const [texts, setTexts] = useState<ReadonlyMap<string, string>>(() => draft?.texts ?? new Map(rewrites.map(({ id, text }) => [id, text])));
  const [refused, setRefused] = useState<ReadonlySet<string>>(draft?.refused ?? new Set());
  const [problem, setProblem] = useState('');
  useEffect(() => { keep({ texts, refused }); }, [texts, refused]);
  const stale = (rewrite: AiRewrite) => current(rewrite.id) !== rewrite.before;
  const kept = rewrites.filter(rewrite => !refused.has(rewrite.id) && !stale(rewrite) && texts.get(rewrite.id)?.trim())
    .map(rewrite => ({ ...rewrite, text: texts.get(rewrite.id)!.trim() })).filter(({ before, text }) => text !== before);

  if (!rewrites.length) return <>
    <p>{t('L’IA ne propose aucun changement.')}</p>
    {children}
    <div className="ai-panel__actions"><button type="button" className="button button-secondary" onClick={close}>{t('Fermer')}</button></div>
  </>;
  return <>
    <ul className="ai-panel__groups">{rewrites.map((rewrite, index) => {
      const { id, before } = rewrite;
      const gone = stale(rewrite);
      return <li key={id} className="ai-panel__card">
        <div className="ai-panel__row">
          <label><input type="checkbox" checked={!gone && !refused.has(id)} disabled={gone} aria-label={t('Remplacer le texte {number}', { number: index + 1 })}
            onChange={event => { const next = new Set(refused); if (event.target.checked) next.delete(id); else next.add(id); setRefused(next); }}/>
          <span className="ai-panel__before">{before}</span></label>
          {current(id) !== undefined && <button type="button" className="icon-button" aria-label={t('Montrer l’objet {number} sur le tableau', { number: index + 1 })} onClick={() => show(id, { texts, refused })}><LocateFixed size={14} aria-hidden="true"/></button>}
        </div>
        {gone ? <p className="field-hint">{t('Ce texte a changé depuis la demande : il reste tel quel.')}</p>
          : <textarea className="ai-panel__after" aria-label={t('Nouveau texte {number}, modifiable', { number: index + 1 })} rows={Math.min(6, Math.max(2, Math.ceil((texts.get(id)?.length ?? 0) / 34)))} maxLength={8000}
            value={texts.get(id)} disabled={refused.has(id)} onChange={event => setTexts(new Map(texts).set(id, event.target.value))}/>}
      </li>;
    })}</ul>
    {unchanged > 0 && <p className="field-hint">{plural(unchanged, 'Un autre texte reste tel quel.', '{unchanged} autres textes restent tels quels.', { unchanged })}</p>}
    {children}
    {(problem || blocked) && <p className="ai-panel__problem" role="alert">{problem || blocked}</p>}
    <div className="ai-panel__actions">
      <button type="button" className="button button-primary" disabled={Boolean(blocked) || !kept.length}
        onClick={() => { const refusal = apply(kept); if (refusal) setProblem(refusal); else close(); }}>
        {plural(Math.max(1, kept.length), 'Remplacer le texte', 'Remplacer {count} textes', { count: kept.length })}</button>
      <button type="button" className="button button-secondary" onClick={close}>{t('Ne rien changer')}</button>
    </div>
  </>;
}
