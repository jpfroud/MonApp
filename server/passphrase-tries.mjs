/**
 * Les phrases fausses d’un lien visiteur protégé. Une phrase juste ne compte pas : une salle entière entre par la même adresse.
 *
 * Chaque réseau a sa part, et chaque lien la sienne. Quand celle du lien est épuisée, un réseau qui ne s’est pas encore trompé sur ce lien garde
 * une part à lui : ceux qui insistent ne ferment pas la porte aux autres.
 *
 * Une phrase en cours de calcul tient sa place dans la part du lien et du réseau large : mille essais envoyés ensemble ne passent pas avant le
 * compte du premier. Un réseau proche n’a que quelques calculs à la fois (password-work.mjs).
 */
import { networkBudget, networksOf } from './networks.mjs';
import { RequestError } from './validation.mjs';

const window = 60_000;
const refuse = seconds => Object.assign(new RequestError(429, 'rate_limited', 'Trop de requêtes. Réessayez dans une minute.'), { retryAfter: seconds });

export function createPassphraseTries(limits, { perNetwork = 20, perLink = 600, perNewNetworks = 300 } = {}) {
  const network = networkBudget(limits, 'visitors:password-ip', { most: perNetwork, wide: perNetwork * 12, window, refuse });
  const link = limits.budget('visitors:password-link', { most: perLink, window, refuse });
  const first = limits.budget('visitors:password-first', { most: 1, window, refuse });
  const newcomers = limits.budget('visitors:password-newcomers', { most: perNewNetworks, window, refuse });

  const pending = new Map(); // Calculs en cours, par réseau large et par lien.
  const hold = key => { const count = (pending.get(key) ?? 0) + 1; pending.set(key, count); return count; };
  const release = key => { const left = pending.get(key) - 1; if (left) pending.set(key, left); else pending.delete(key); };

  return {
    /** Avant le calcul : refuse, ou rend `wrong()`, qui comptera la phrase fausse, et `done()`, à appeler dans tous les cas. */
    async admit(address, linkId) {
      const { wide } = networksOf(address);
      const from = `${linkId}\0${wide}`;
      const held = [];
      const holding = key => { held.push(key); return hold(key); };
      const done = () => { for (const key of held.splice(0)) release(key); };
      try {
        await network.ready(address, holding(`réseau\0${wide}`));
        let shared = link;
        try { await link.ready(linkId, holding(`lien\0${linkId}`)); } catch (error) {
          if (error?.status !== 429) throw error;
          release(held.pop());
          if (await first.spent(from)) throw error;
          await newcomers.ready(linkId, holding(`nouveau\0${linkId}`));
          shared = newcomers;
        }
        return { done, wrong() {
          network.charge(address, 1);
          first.charge(from, 1);
          shared.charge(linkId, 1);
        } };
      } catch (error) { done(); throw error; }
    },
  };
}
