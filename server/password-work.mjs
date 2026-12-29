/**
 * Les calculs de mots de passe de ce processus, comptes et liens de visite ensemble : deux à la fois, chacun coûte du temps et de la mémoire.
 *
 * Les autres attendent leur tour par réseau, un calcul chacun : celui qui en demande cent n’attend que derrière lui-même, et une personne
 * venue d’ailleurs passe au tour suivant. Chaque réseau proche n’a que quelques places ; les suivants attendent qu’une se libère, un moment et en
 * nombre limité, car toute une salle entre par la même adresse. La place se prend avant de compter l’essai : un refus n’en coûte aucun.
 */
import { networksOf } from './networks.mjs';

export function createPasswordWork({ atOnce = 2, patience = 15_000, crowd = 60 } = {}) {
  let running = 0;
  /** Sorte et réseau large → calculs prêts, dans l’ordre des tours : servi, il repart à la fin. */
  const turns = new Map();
  const places = new Map();
  /** Sans place encore : sorte et réseau proche → ceux qui attendent qu’une se libère. */
  const lobby = new Map();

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

  /** Prend une place ; `refuse` si trop de monde attend déjà, ou trop longtemps. */
  function enter(key, most, refuse) {
    const taken = places.get(key) ?? 0;
    if (taken < most) { places.set(key, taken + 1); return undefined; }
    const line = lobby.get(key) ?? [];
    if (line.length >= crowd) throw refuse();
    lobby.set(key, line);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        line.splice(line.indexOf(admit), 1);
        if (!line.length) lobby.delete(key);
        reject(refuse());
      }, patience);
      function admit() { clearTimeout(timer); resolve(); }
      line.push(admit);
    });
  }
  function leave(key) {
    const line = lobby.get(key);
    if (line) { // Sa place passe au suivant.
      const admit = line.shift();
      if (!line.length) lobby.delete(key);
      admit();
      return;
    }
    const left = places.get(key) - 1;
    if (left) places.set(key, left); else places.delete(key);
  }

  return {
    /** `most` : places de ce `kind` pour un réseau proche ; `refuse` : l’erreur sans place ; `before` : compter l’essai, une fois la place prise ;
     * `due` : la revoir juste avant le calcul, car ceux qui sont passés devant ont pu épuiser la part ; `gone` : la personne est partie, le calcul ne sert plus. */
    async run({ address = '', kind, most = Infinity, refuse, before, due, gone = () => false }, action) {
      const { near, wide } = networksOf(address);
      const key = `${kind}\0${near}`;
      await enter(key, most, refuse);
      let started = false;
      try {
        if (gone()) throw refuse();
        await before?.();
        await turn(`${kind}\0${wide}`);
        started = true;
        leave(key);
        if (gone()) throw refuse();
        await due?.();
        return await action();
      } finally {
        if (started) { running--; next(); } else leave(key);
      }
    },
  };
}

/** Calculs prêts à la fois pour un même réseau. */
export const placesPerNetwork = 4;

/** Une seule file par processus. */
export const passwordWork = createPasswordWork();
