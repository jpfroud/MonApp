/**
 * Un ménage par petits lots : chacun rend la base et le fil principal aux autres. Un lot plein en appelle un autre après `pause`, `parts` fois au plus :
 * un seul petit lot par minute ne suivrait pas une grande installation, et la place jamais rendue finirait par manquer à tous.
 * `work` rend vrai s’il en reste sans doute.
 */
/** Sessions échues effacées à la fois. */
export const expiredSessionBatch = 1000;

export function pacedCleanup(work, { parts = 200, pause = 250, allowed = () => true, report }) {
  let next;
  function run(left = parts) {
    clearTimeout(next);
    if (!allowed()) return;
    try { if (work() && left > 1) next = setTimeout(run, pause, left - 1).unref(); } catch (error) { report(error); }
  }
  return { run: () => run(), stop: () => clearTimeout(next) };
}
