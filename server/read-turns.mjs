const longestPauseMs = 40;
const crowd = 32;

/**
 * Fait passer une par une des lectures lourdes demandées en même temps, avec une pause entre deux : les modifications et la liaison en direct
 * des autres passent dans l’intervalle. La pause suit la durée de la lecture qui vient de finir ; une lecture isolée n’attend pas.
 * Au-delà de `crowd` demandes, la pause se réduit au strict nécessaire, pour que la dernière page soit servie avant d’abandonner.
 */
export function createReadTurns({ clock = () => performance.now(), pause = ms => new Promise(resolve => setTimeout(resolve, ms)) } = {}) {
  let last = Promise.resolve();
  let freeAt = 0;
  let waiting = 0;

  /** `read` est synchrone, et vérifie elle-même les droits au moment où son tour vient. `gone` : la page n’attend plus la réponse. */
  return async function inTurn(read, gone = () => false) {
    const before = last;
    const { promise, resolve: leave } = Promise.withResolvers();
    last = promise;
    waiting++;
    try {
      await before;
      if (gone()) return undefined;
      const rest = freeAt - clock();
      if (rest > 0) await pause(waiting > crowd ? 1 : Math.ceil(rest));
      if (gone()) return undefined;
      const start = clock();
      try { return read(); }
      finally {
        const end = clock();
        freeAt = end + Math.min(longestPauseMs, end - start);
      }
    } finally {
      waiting--;
      leave();
    }
  };
}
