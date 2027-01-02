/** Au-delà, le ménage d’un serveur en avance effacerait ce qui vaut encore : sessions, liens de visite, fichiers et versions à rétablir. */
const tolerated = 5 * 60_000;

const spoken = gap => {
  const seconds = Math.round(Math.abs(gap) / 1000);
  const [size, unit] = seconds >= 2 * 86_400 ? [86_400, 'days'] : seconds >= 2 * 3600 ? [3600, 'hours'] : [60, 'minutes'];
  return `${Math.round(seconds / size)} ${unit} ${gap > 0 ? 'ahead of' : 'behind'}`;
};

/**
 * Compare l’heure de ce serveur à celle de la base, au plus une fois par minute. Rend vrai tant qu’elles s’accordent. `gap` : l’écart en
 * millisecondes, positif si ce serveur avance. Une base muette ne dit rien de l’heure : la dernière réponse vaut encore.
 */
export function createClockWatch(gap, { every = 60_000, now = () => performance.now(), report = line => console.error(line) } = {}) {
  let checkedAt = -Infinity;
  let sound = true;
  return function agrees() {
    if (now() - checkedAt < every) return sound;
    checkedAt = now();
    let difference;
    try { difference = gap(); } catch { return sound; }
    const before = sound;
    sound = Math.abs(difference) <= tolerated;
    if (before && !sound) report(`Canevif clock: this server is ${spoken(difference)} the database. Sessions and links would expire at the wrong time, so background cleanup waits. Set the time of this machine and of the database server (NTP).`);
    if (!before && sound) report('Canevif clock: the server and the database agree again. Background cleanup resumes.');
    return sound;
  };
}
