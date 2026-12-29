/**
 * La réponse d’une publication intégrée, préparée une fois pour tous ses lecteurs, dans un poste quand il y en a.
 *
 * Seul le contenu se garde. À chaque demande, le droit se relit en base avant de répondre, puis encore après une préparation :
 * `authorize()` lève si la publication est retirée, et rend `stamp`, ce dont dépend le contenu, et `veil`, ce qu’il doit cacher.
 */
import { RequestError } from './validation.mjs';

/** Un tableau long à préparer et très actif sert un moment la même image à tous : sans cela, chaque geste ferait tout préparer de nouveau. */
const settled = cost => cost > 50 ? Math.min(2000, 4 * cost) : 0;
/** Garde-fou : même si rien ne semble avoir changé. */
const longestMs = 30_000;
const mostBytes = 64 * 1024 * 1024;

/**
 * Des lecteurs lents retiennent les contenus successifs d’un tableau actif, que plus rien d’autre ne garde. Au-delà de cette part, un contenu
 * de plus attend : les réponses des membres gardent la leur.
 */
export function createBodyBudget({ most = 96 * 1024 * 1024, busy }) {
  const users = new Map();
  let total = 0;
  /** Rend de quoi libérer. Un contenu seul passe toujours, et un contenu déjà en cours d’envoi ne coûte rien de plus. */
  return function hold(body) {
    if (!users.has(body)) {
      if (total && total + body.length > most) throw busy();
      total += body.length;
    }
    users.set(body, (users.get(body) ?? 0) + 1);
    let held = true;
    return () => {
      if (!held) return;
      held = false;
      const left = users.get(body) - 1;
      if (left) users.set(body, left); else { users.delete(body); total -= body.length; }
    };
  };
}

/** Une place qui rend aussi autre chose. Même une réponse en file, dont la connexion meurt avant son tour, rend la sienne : voir `sendSteadily`. */
export const placeWith = (place, release) => Object.assign(() => { release(); place(); }, { moved: place.moved, cutWith: place.cutWith });

export function createEmbedAnswers({ prepare, now = () => performance.now() }) {
  /** Publication → { stamp, veil, at, answer ou error }, la plus ancienne demandée en premier. */
  const kept = new Map();
  /** Publication → la préparation en cours, que tous ses lecteurs attendent. */
  const preparing = new Map();

  const size = ({ answer }) => answer?.body.length ?? 0;
  function keep(key, entry) {
    kept.delete(key);
    kept.set(key, entry);
    let total = 0;
    for (const each of kept.values()) total += size(each);
    for (const [old, each] of kept) {
      if (total <= mostBytes && kept.size <= 200 || old === key) break;
      kept.delete(old);
      total -= size(each);
    }
  }
  function known(key, { stamp, veil }, asked) {
    const entry = kept.get(key);
    if (!entry || entry.veil !== veil) return undefined;
    const age = now() - entry.at;
    return entry.at >= asked || age < settled(entry.cost) || entry.stamp === stamp && age < longestMs ? entry : undefined;
  }
  function start(key, given) {
    const at = now();
    const work = (async () => {
      const { stamp, veil, ...answer } = await prepare(given);
      return { stamp, veil, at, cost: now() - at, answer };
    })().catch(error => {
      if (!(error instanceof RequestError)) throw error;
      return { ...given.right, at, cost: now() - at, error }; // Un tableau trop grand ne se relit pas pour chaque lecteur.
    }).then(entry => { keep(key, entry); return entry; }).finally(() => preparing.delete(key));
    preparing.set(key, work);
    return work;
  }

  /** `given` : ce que reçoit `prepare`. */
  return async function answer(key, authorize, given) {
    const asked = now();
    for (let turn = 0; turn < 4; turn++) {
      const right = authorize();
      const entry = known(key, right, asked);
      if (entry) {
        kept.delete(key);
        kept.set(key, entry);
        if (entry.error) throw entry.error;
        return { ...entry.answer, ...right };
      }
      await (preparing.get(key) ?? start(key, { ...given, right }));
    }
    throw Object.assign(new RequestError(503, 'read_interrupted', 'Les droits changent en ce moment. Réessayez dans un instant.'), { retryAfter: 1 });
  };
}
