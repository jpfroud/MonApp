/**
 * Les calculs de mots de passe de ce processus, comptes et liens de visite ensemble : deux à la fois, chacun coûte du temps et de la mémoire.
 *
 * Les autres attendent leur tour par réseau, un calcul chacun : celui qui en demande cent n’attend que derrière lui-même, et une personne
 * venue d’ailleurs passe au tour suivant. Chaque réseau proche n’a que quelques places ; la place se prend avant de compter l’essai, pour qu’un
 * refus faute de place ne coûte aucun essai.
 */
import { networksOf } from './networks.mjs';

export function createPasswordWork({ atOnce = 2 } = {}) {
  let running = 0;
  /** Réseau large → calculs prêts, dans l’ordre des tours : servi, il repart à la fin. */
  const turns = new Map();
  const places = new Map();

  function next() {
    while (running < atOnce && turns.size) {
      const [network, waiting] = turns.entries().next().value;
      turns.delete(network);
      const start = waiting.shift();
      if (waiting.length) turns.set(network, waiting);
      running++;
      start();
    }
  }
  function turn(network) {
    return new Promise(start => {
      const waiting = turns.get(network);
      if (waiting) waiting.push(start); else turns.set(network, [start]);
      next();
    });
  }

  return {
    /** `most` : places de ce `kind` pour un réseau proche ; `refuse` : l’erreur sans place ; `before` : compter l’essai, une fois la place prise. */
    async run({ address = '', kind, most = Infinity, refuse, before }, action) {
      const { near, wide } = networksOf(address);
      const key = `${kind}\0${near}`;
      const taken = places.get(key) ?? 0;
      if (taken >= most) throw refuse();
      places.set(key, taken + 1);
      let started = false;
      const leave = () => {
        const left = places.get(key) - 1;
        if (left) places.set(key, left); else places.delete(key);
      };
      try {
        await before?.();
        await turn(wide);
        started = true;
        leave();
        return await action();
      } finally {
        if (started) { running--; next(); } else leave();
      }
    },
  };
}

/** Une seule file par processus. */
export const passwordWork = createPasswordWork();
