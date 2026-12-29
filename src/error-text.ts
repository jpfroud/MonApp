import { t } from './i18n/text.ts';

/** Message à montrer pour une demande qui a échoué. Sans réponse du serveur, le navigateur n’a qu’un message technique, dans sa langue. */
export function errorText(error: unknown, fallback = t('Une erreur est survenue.')) {
  if (error instanceof TypeError || error instanceof Error && error.name === 'TimeoutError') return unreachable();
  return error instanceof Error ? error.message : fallback;
}

export const unreachable = () => t('Le serveur ne répond pas. Vérifiez votre connexion, puis réessayez.');

/** Pendant un redémarrage, une demande peut partir vers un serveur déjà éteint : personne ne la refuse, et le navigateur attendrait deux minutes. */
const patience = {
  again: 5_000,
  /** Un serveur qui s’arrête finit ses réponses en cours pendant douze secondes (drain, server/index.mjs), et refuse les nouvelles demandes. */
  grace: 12_000,
  last: 60_000,
  /** Quand l’appelant peut arrêter la demande : assez pour la plus longue attente qu’un écran se donne. */
  longest: 180_000,
};
/** Ces créations portent un `requestId` : le serveur rend la première réponse à qui les renvoie. */
const repeatable = /^\/api\/boards(?:\/[^/?]+\/comments)?$/u;
function repeats(path: string, { method = 'GET', body }: RequestInit) {
  if (method === 'GET') return true;
  if (method !== 'POST' || typeof body !== 'string' || !repeatable.test(path)) return false;
  return typeof (JSON.parse(body) as { requestId?: unknown }).requestId === 'string';
}

type Attempt = { answer: Promise<Response>; stop: () => void };
type Outcome = { from: Attempt; sound: boolean; response?: Response; error?: unknown };
/** Un refus de passage, comme pendant un arrêt, ne vaut pas une réponse : l’autre essai peut encore en donner une. */
const outcomeOf = (from: Attempt): Promise<Outcome> => from.answer.then(
  response => ({ from, response, sound: response.status !== 429 && response.status < 500 }), error => ({ from, error, sound: false }));

/**
 * Restée muette `again` millisecondes, la demande repart une fois sur une autre liaison, sans arrêter la première : un serveur lent garde tout son temps.
 * La première bonne réponse l’emporte et l’autre essai s’arrête. Si l’un échoue, l’autre a encore `grace` pour répondre.
 */
async function askTwice(path: string, init: RequestInit, { again, grace, last, longest }: typeof patience) {
  const timers: ReturnType<typeof setTimeout>[] = [];
  const after = (ms: number) => new Promise<undefined>(resolve => { timers.push(setTimeout(resolve, ms, undefined)); });
  const attempt = (more?: RequestInit): Attempt => {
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
    const outcomes = [outcomeOf(first), outcomeOf(second)];
    let won = await Promise.race([...outcomes, after(init.signal ? longest : last)]);
    if (won && !won.sound) {
      const other = await Promise.race([outcomes[won.from === first ? 1 : 0], after(grace)]);
      if (other?.sound) won = other;
    }
    for (const one of [first, second]) if (!won?.response || one !== won.from) one.stop();
    if (!won) throw new DOMException(unreachable(), 'TimeoutError');
    if (!won.response) throw won.error;
    return won.response;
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
