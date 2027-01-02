import { errorName } from './error-name.mjs';

/** Au plus par paquet : de longs documents peuvent suivre de courtes notes. */
const mostRead = 400;

/**
 * Donne leur forme commune aux textes rangés par une version d’avant (library-search.mjs), sans retarder le démarrage ni gêner le service : des
 * paquets courts, espacés, dont la taille suit le temps qu’ils prennent. Un seul pod à la fois s’en charge (`tends`) ; le rang atteint est dans la
 * base, et tout autre reprend de là. Une fois au bout, il ne reste rien à faire.
 */
export function completeSearchForms(step, { tends = () => true, delay = 300_000, pause = 250, target = 15, report = error => console.error('Canevif search index:', errorName(error)) } = {}) {
  let size = 50, timer;
  const again = wait => { timer = setTimeout(run, wait).unref(); };
  function run() {
    if (!tends()) return again(30_000);
    const start = performance.now();
    let result;
    // Base occupée ou absente : le même paquet se rejoue plus tard, en plus petit.
    try { result = step(size); } catch (error) { report(error); size = Math.max(1, size >> 1); return again(30_000); }
    const took = performance.now() - start;
    if (result.done) return;
    size = Math.round(Math.min(mostRead, Math.max(5, size * Math.min(2, Math.max(0.25, target / Math.max(took, 1))))));
    // Le service garde au moins neuf dixièmes de son temps.
    again(Math.max(pause, took * 9));
  }
  // D’abord le temps qu’une mise à jour remplace les pods d’avant, qui rangent encore à l’ancienne façon.
  again(delay);
  return { stop() { clearTimeout(timer); } };
}
