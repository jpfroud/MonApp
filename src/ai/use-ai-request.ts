import { useEffect, useRef, useState } from 'react';
import { aiUnreachable, askAi, type AiAnswer } from './ai-request';
import { t } from '../i18n/text.ts';

export type AiState = { kind: 'idle' } | { kind: 'asking'; text: string; progress?: string } | { kind: 'failed'; message: string } | { kind: 'ready'; answer: AiAnswer };
export type AiQuery = Pick<Parameters<typeof askAi>[0], 'feature' | 'objectIds' | 'prompt' | 'options'>;

/** Une demande à la fois. Refermer le volet l’arrête, jusqu’au modèle. */
export function useAiRequest({ boardId, accountId, scope, blocked, known }: { known?: AiAnswer; boardId: string; accountId: string; scope: () => string | undefined; blocked?: string }) {
  const [state, setState] = useState<AiState>(known ? { kind: 'ready', answer: known } : { kind: 'idle' });
  const request = useRef<AbortController>(undefined);
  useEffect(() => () => request.current?.abort(), []);

  async function ask(query: AiQuery): Promise<AiAnswer | undefined> {
    request.current?.abort();
    const { signal } = request.current = new AbortController();
    setState({ kind: 'asking', text: '' });
    try {
      const draftScope = scope();
      if (!draftScope) throw new Error(blocked);
      const answer = await askAi({ boardId, accountId, draftScope, ...query, signal, onText: text => { if (!signal.aborted) setState({ kind: 'asking', text }); },
        onProgress: (step, steps) => { if (!signal.aborted) setState({ kind: 'asking', text: '', progress: step < steps ? t('Lecture du tableau : partie {step} sur {parts}…', { step, parts: steps - 1 }) : t('L’IA réunit ce qu’elle a relevé…') }); } });
      if (signal.aborted) return undefined;
      setState({ kind: 'ready', answer });
      return answer;
    } catch (error) {
      if (!signal.aborted) setState({ kind: 'failed', message: error instanceof Error && error.message || aiUnreachable });
      return undefined;
    }
  }
  return {
    state, ask,
    stop() { request.current?.abort(); setState({ kind: 'failed', message: t('Demande annulée. Rien n’a changé sur le tableau.') }); },
    reset() { request.current?.abort(); setState({ kind: 'idle' }); },
  };
}
