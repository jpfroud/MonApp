import type { AiAsk } from './AiPanel';
import type { AiAnswer, AiGroup, AiLanguage } from './ai-request';

export type AiOptions = { length?: 'normal' | 'shorter' | 'longer'; groups?: number; language?: AiLanguage };
export type AiReportDraft = { title: string; text: string; sources: string[] };
export type AiExchange = { question: string; answer: AiAnswer };
export type AiRewriteDraft = { texts: ReadonlyMap<string, string>; refused: ReadonlySet<string> };
/** Une proposition sur la sélection, telle que la personne l’a laissée. */
export type AiProposal = { ask: AiAsk; answer: AiAnswer; options: AiOptions; text: string; groups: AiGroup[]; rewrites?: AiRewriteDraft };
/**
 * La proposition ou le compte rendu en cours de relecture et les réponses déjà reçues, en mémoire tant que le tableau reste ouvert : sur un téléphone, montrer un
 * objet cité ferme le volet, et il faut retrouver son travail en le rouvrant.
 */
export type AiKept = { report?: { answer: AiAnswer; sections: AiReportDraft[] }; thread?: AiExchange[]; last?: 'report' | 'question'; proposal?: AiProposal };
