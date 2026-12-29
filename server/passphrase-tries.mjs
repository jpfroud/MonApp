/**
 * Les phrases fausses d’un lien visiteur protégé. Une phrase juste ne compte pas : une salle entière entre par la même adresse.
 *
 * Chaque réseau a sa part, et chaque lien la sienne. Quand celle du lien est épuisée, un réseau qui ne s’est pas encore trompé sur ce lien garde
 * une part à lui : ceux qui insistent ne ferment pas la porte aux autres.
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

  return {
    /** Avant le calcul : refuse, ou rend la fonction qui comptera la phrase si elle est fausse. */
    async admit(address, linkId) {
      const from = `${linkId}\0${networksOf(address).wide}`;
      await network.ready(address);
      let shared = link;
      try { await link.ready(linkId); } catch (error) {
        if (error?.status !== 429) throw error;
        if (await first.spent(from)) throw error;
        await newcomers.ready(linkId);
        shared = newcomers;
      }
      return () => {
        network.charge(address, 1);
        first.charge(from, 1);
        shared.charge(linkId, 1);
      };
    },
  };
}
