import { spoken } from '../phrase.mjs';
import { RequestError } from '../validation.mjs';
import { aiRequestInput } from './board-ai.mjs';
import { readerLanguage } from './prompts.mjs';

/** Une ligne au moins toutes les dix secondes : un routeur coupe une réponse muette, souvent après trente. */
const pulse = 10_000;

/**
 * `POST /api/boards/:id/ai/:fonction`. La réponse arrive ligne par ligne, en JSON : `text` montre le texte qui s’écrit, `done` porte la
 * proposition et `error` dit pourquoi il n’y en a pas. Fermer la page ou annuler arrête aussitôt la demande au modèle.
 */
export async function answerBoardAi({ request, response, feature, boardId, assistant, boardAi, principal, readJson, requirePrincipalSession }) {
  const input = { ...aiRequestInput(feature, await readJson(request, false, 32 * 1024)), personalBoards: assistant.personalBoards };
  requirePrincipalSession(request, principal);
  const userId = principal.accountId;
  const leave = assistant.enter(userId);
  const lifetime = new AbortController();
  const disconnected = () => lifetime.abort(new DOMException('La demande est terminée.', 'AbortError'));
  let heart;
  let watch;
  try {
    const source = boardAi.source(boardId, userId, input, principal);
    const { items, skipped, votes, space } = source;
    response.once('close', disconnected);
    if (response.destroyed) disconnected();
    const seen = {};
    const check = known => {
      requirePrincipalSession(request, principal);
      return boardAi.check(boardId, userId, input, principal, source, known);
    };
    const send = event => {
      if (response.destroyed) return;
      if (!response.headersSent) response.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' });
      response.write(`${JSON.stringify(event)}\n`);
    };
    heart = setInterval(() => send({ type: 'wait' }), pulse).unref();
    watch = setInterval(() => { try { check(seen); } catch (error) { lifetime.abort(error); } }, 1000).unref();
    let shown = 0;
    const result = await assistant.run({ feature, options: input.options, prompt: input.prompt, language: readerLanguage(request.headers['accept-language']), items, person: userId, space, board: boardId, signal: lifetime.signal,
      // Un grand tableau part en plusieurs fois : les droits et ce qui se voit se relisent avant chacune.
      beforeNext: () => check(), onProgress: (step, steps) => send({ type: 'progress', step, steps }),
      onText(written) {
        // Le texte entier à chaque fois, quatre fois par seconde au plus, une seule pour un grand tableau : la page remplace, sans rien recoller.
        const time = Date.now();
        if (time - shown < (items.length > 500 ? 1000 : 250)) return;
        shown = time;
        const text = written();
        if (!text) return;
        check(seen);
        send({ type: 'text', text });
      } });
    lifetime.signal.throwIfAborted();
    check();
    send({ type: 'done', result: { ...result, ...(skipped && { skipped }), ...(feature === 'report' && { votes }) } });
  } catch (error) {
    if (response.destroyed) return;
    // Rien n’est encore parti : l’erreur garde son code HTTP.
    if (!response.headersSent) throw error;
    const known = error instanceof RequestError;
    if (!known) console.error('Canevif AI:', error?.name);
    response.write(`${JSON.stringify({ type: 'error', code: known ? error.code : 'ai_unavailable', ...spoken(known ? error.spoken : 'L’IA ne répond pas pour l’instant. Rien n’a changé sur le tableau.') })}\n`);
  } finally {
    leave();
    clearInterval(heart);
    clearInterval(watch);
    response.off('close', disconnected);
  }
  response.end();
}
