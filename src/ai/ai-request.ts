import { language, serverText, t } from '../i18n/text.ts';
/** Ce que l’installation propose, lu avec le tableau. Absent : aucune trace d’IA dans la page. */
export type AiOffer = { features: readonly string[]; /** Nom lisible de l’IA qui répond à chaque fonction. */ labels?: Readonly<Record<string, string>> };
export type AiSelectionFeature = 'summary' | 'themes' | 'tone' | 'title' | 'correct' | 'rewrite' | 'shorten' | 'translate';
export type AiCreation = 'ideas' | 'mindmap' | 'diagram' | 'grid';
export type AiTreeNode = { label: string; parent: number | null; depth: number };
export type AiDiagram = { nodes: { id: string; label: string; shape: 'rect' | 'rounded' | 'diamond' | 'ellipse' }[]; edges: { from: string; to: string; label?: string }[] };
export type AiPassage = { kind: 'paragraph' | 'point'; text: string; sources: string[] };
/** Un point et les objets dont il vient. */
export type AiPoint = { text: string; sources: string[] };
export type AiReport = { summary: AiPoint[]; decisions: AiPoint[]; actions: AiPoint[] };
export type AiVote = { name: string; results: { id: string; count: number }[] };
export type AiGroup = { title: string; ids: string[] };
export type AiRewrite = { id: string; before: string; text: string };
export type AiAnswer = {
  passages?: AiPassage[]; groups?: AiGroup[]; rest?: string[]; titles?: string[]; rewrites?: AiRewrite[]; unchanged?: number;
  ideas?: string[]; tree?: AiTreeNode[]; diagram?: AiDiagram; grid?: string[][]; branches?: string[];
  report?: AiReport; votes?: AiVote[]; /** Objets lus, puis objets du tableau que cette personne peut faire lire. */ read?: number; total?: number;
  /** Textes que l’IA n’a pas rendus : ils restent tels quels. */
  missing?: number;
  /** Objets choisis mais pas envoyés, textes raccourcis, réponse arrêtée avant la fin. */
  skipped?: number; shortened?: number; cut?: boolean;
};

export const aiUnreachable = t('L’IA ne répond pas pour l’instant. Rien n’a changé sur le tableau.');
/** Le serveur écrit au moins une ligne toutes les dix secondes : au-delà, la liaison est coupée. */
const silence = 35_000;

export class AiError extends Error {}

/** Envoie une demande et rend la proposition. `onText` reçoit tout le texte déjà écrit, à chaque avancée. */
export async function askAi({ boardId, accountId, draftScope, feature, objectIds, prompt, options, signal, onText, onProgress }: {
  boardId: string; accountId: string; draftScope: string; feature: string; objectIds?: readonly string[]; prompt?: string; options?: object;
  signal: AbortSignal; onText: (text: string) => void;
  /** Un grand tableau se lit en plusieurs parties. */
  onProgress?: (step: number, steps: number) => void;
}): Promise<AiAnswer> {
  const quiet = new AbortController();
  let timer = window.setTimeout(() => quiet.abort(), silence);
  const heard = () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => quiet.abort(), silence);
  };
  let answer: AiAnswer | undefined;
  const read = (line: string) => {
    if (!line) return;
    const event = JSON.parse(line) as { type: string; text?: string; step?: number; steps?: number; result?: AiAnswer; message?: string };
    if (event.type === 'text' && event.text) onText(event.text);
    else if (event.type === 'progress' && event.step && event.steps) onProgress?.(event.step, event.steps);
    else if (event.type === 'error') throw new AiError(serverText(event) ?? aiUnreachable);
    else if (event.type === 'done') answer = event.result;
  };
  try {
    const response = await fetch(`/api/boards/${encodeURIComponent(boardId)}/ai/${feature}`, {
      method: 'POST', credentials: 'same-origin', signal: AbortSignal.any([signal, quiet.signal]),
      // La langue de la page : une demande trop courte pour dire la sienne reçoit sa réponse dans celle-ci.
      headers: { 'Content-Type': 'application/json', 'Accept-Language': language, 'X-Canevif-Account': accountId },
      body: JSON.stringify({ draftScope, ...(objectIds && { objectIds }), ...(prompt !== undefined && { prompt }), ...(options && { options }) }),
    });
    if (!response.ok || !response.body) {
      const refusal = await response.json().catch(() => undefined) as { error?: string } | undefined;
      throw new AiError(serverText(refusal) ?? refusal?.error ?? aiUnreachable);
    }
    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
    let kept = '';
    for (let step = await reader.read(); !step.done; step = await reader.read()) {
      heard();
      const lines = (kept + step.value).split('\n');
      kept = lines.pop() ?? '';
      lines.forEach(read);
    }
    read(kept);
    if (!answer) throw new AiError(aiUnreachable);
    return answer;
  } catch (error) {
    if (signal.aborted || error instanceof AiError) throw error;
    throw new AiError(aiUnreachable);
  } finally {
    window.clearTimeout(timer);
    // Une erreur au milieu de la réponse libère aussi la liaison.
    quiet.abort();
  }
}

export const aiLanguages = { fr: t('Français'), en: t('Anglais'), es: t('Espagnol'), de: t('Allemand'), it: t('Italien'), pt: t('Portugais'), nl: t('Néerlandais'), pl: t('Polonais'), ar: t('Arabe'), zh: t('Chinois'), ja: t('Japonais') };
export type AiLanguage = keyof typeof aiLanguages;
const languageKey = 'canevif:ai-language';
export function lastAiLanguage(): AiLanguage {
  try { const kept = localStorage.getItem(languageKey); return kept && Object.hasOwn(aiLanguages, kept) ? kept as AiLanguage : 'en'; } catch { return 'en'; }
}
export function rememberAiLanguage(language: AiLanguage) {
  try { localStorage.setItem(languageKey, language); } catch { /* Le choix repart de l’anglais. */ }
}

/** Ce qui part n’est pas le même selon la fonction : chaque avis se lit une fois. */
export const aiNoticeOf = (label: string | undefined, sent: 'prompt' | 'board') => `${label ?? ''}\n${sent}`;
const noticeKey = (accountId: string) => `canevif:ai-notice:${accountId}`;
function noticesRead(accountId: string): string[] {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(noticeKey(accountId)) ?? '[]');
    return Array.isArray(kept) ? kept.filter(label => typeof label === 'string') : [];
  } catch { return []; }
}
/** L’avis se lit une fois par personne, et de nouveau pour une IA que l’exploitation nomme autrement. */
export const aiNoticeRead = (accountId: string, label = '') => noticesRead(accountId).includes(label);
export function rememberAiNotice(accountId: string, label = '') {
  try { localStorage.setItem(noticeKey(accountId), JSON.stringify([...new Set([...noticesRead(accountId), label])].slice(-20))); } catch { /* Sans mémoire locale, l’avis revient à la prochaine ouverture. */ }
}

/** Le résumé tel qu’il se pose et se copie. */
export const summaryText = (passages: readonly AiPassage[]) => passages.map(({ kind, text }) => kind === 'point' ? `• ${text}` : text).join('\n');
