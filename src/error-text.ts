import { t } from './i18n/text.ts';

/** Message à montrer pour une demande qui a échoué. Sans réponse du serveur, le navigateur n’a qu’un message technique, dans sa langue. */
export function errorText(error: unknown, fallback = t('Une erreur est survenue.')) {
  if (error instanceof TypeError || error instanceof Error && error.name === 'TimeoutError') return unreachable();
  return error instanceof Error ? error.message : fallback;
}

export const unreachable = () => t('Le serveur ne répond pas. Vérifiez votre connexion, puis réessayez.');

/** Pendant un redémarrage, une demande peut partir vers un serveur déjà éteint : personne ne la refuse, et le navigateur attendrait deux minutes. */
const patience = { again: 5_000, last: 60_000 };
/** Ces créations portent un `requestId` : le serveur rend la première réponse à qui les renvoie. */
const repeatable = /^\/api\/boards(?:\/[^/?]+\/comments)?$/u;
function repeats(path: string, { method = 'GET', body }: RequestInit) {
  if (method === 'GET') return true;
  if (method !== 'POST' || typeof body !== 'string' || !repeatable.test(path)) return false;
  return typeof (JSON.parse(body) as { requestId?: unknown }).requestId === 'string';
}

/**
 * Restée muette `again` millisecondes, la demande repart une fois sur une autre liaison, sans arrêter la première : un serveur lent garde tout son temps.
 * La première réponse l’emporte, l’autre s’arrête. Le second essai, lui, tranche s’il échoue : le serveur est là, et refuse, ou n’y est plus.
 */
async function askTwice(path: string, init: RequestInit, { again, last }: typeof patience) {
  const timers: ReturnType<typeof setTimeout>[] = [];
  const after = (ms: number) => new Promise<undefined>(resolve => { timers.push(setTimeout(resolve, ms, undefined)); });
  const attempt = (more?: RequestInit) => {
    const stop = new AbortController();
    const answer = fetch(path, { ...init, ...more, signal: init.signal ? AbortSignal.any([init.signal, stop.signal]) : stop.signal });
    answer.catch(() => {}); // L’essai arrêté n’intéresse plus personne.
    return { answer, stop: () => stop.abort() };
  };
  const first = attempt();
  try {
    const early = await Promise.race([first.answer, after(again)]);
    if (early) return early;
    // Sans `no-store`, le navigateur ferait attendre cette lecture derrière la première.
    const second = attempt({ cache: 'no-store' });
    const bySecond = second.answer.then(response => ({ response, other: first }));
    const byFirst = first.answer.then(response => ({ response, other: second }), () => bySecond);
    try {
      // Qui a donné son propre délai le garde.
      const won = await Promise.race([byFirst, bySecond, ...(init.signal ? [] : [after(last)])]);
      if (!won) throw new DOMException(unreachable(), 'TimeoutError');
      won.other.stop();
      return won.response;
    } catch (error) {
      first.stop();
      second.stop();
      throw error;
    }
  } finally { timers.forEach(clearTimeout); }
}

/**
 * Demande au serveur : sans réponse, l’erreur garde sa nature mais porte ce message, que les volets affichent tel quel. Seules une lecture, et une création
 * que le serveur reconnaît, repartent d’elles-mêmes : renvoyer toute autre écriture pourrait la doubler.
 */
export async function reach(path: string, init: RequestInit, limits = patience) {
  try {
    return await (repeats(path, init) ? askTwice(path, init, limits) : fetch(path, init));
  } catch (error) {
    if (error instanceof TypeError) throw new TypeError(unreachable(), { cause: error });
    if (error instanceof DOMException && error.name === 'TimeoutError') throw new DOMException(unreachable(), 'TimeoutError');
    throw error;
  }
}
