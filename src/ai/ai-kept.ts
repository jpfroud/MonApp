import type { AiAnswer } from './ai-request';

export type AiReportDraft = { title: string; text: string; sources: string[] };
export type AiExchange = { question: string; answer: AiAnswer };
/**
 * Le compte rendu en cours de relecture et les réponses déjà reçues, en mémoire tant que le tableau reste ouvert : sur un téléphone, montrer un
 * objet cité ferme le volet, et il faut retrouver son travail en le rouvrant.
 */
export type AiKept = { report?: { answer: AiAnswer; sections: AiReportDraft[] }; thread?: AiExchange[]; last?: 'report' | 'question' };
