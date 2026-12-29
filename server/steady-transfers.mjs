/**
 * Places des transferts de fichiers. Une personne sur une liaison lente garde la sienne tant que ses octets avancent ; un transfert qui n’avance
 * presque plus la rend. Quand tout est pris, une place revient d’abord à qui arrive si un transfert est resté sous le débit d’une liaison lente ordinaire.
 */
import { transferPace } from './transfer-pace.mjs';
export { transferPace };

/**
 * `yields` : un compte ou une part pleine rend lui aussi la place de son transfert le plus lent, au lieu de refuser.
 * Le débit se juge alors transfert par transfert : une seule personne ne garde pas cent places presque arrêtées.
 */
export function createTransferPlaces({ account, total = 16, share = 12, yields = false, busy, pace = transferPace, now = () => performance.now(), checkMs = 1_000 }) {
  const active = new Set();
  let timer;
  /** Les transferts simultanés d’un compte se partagent sa liaison. */
  const together = ({ accountId }) => { if (yields) return 1; let found = 0; for (const place of active) if (place.accountId === accountId) found++; return Math.max(1, found); };
  /**
   * Ajoute à chaque place ce qu’elle doit pour le temps écoulé, au partage du moment : la fin d’un transfert voisin n’alourdit pas le passé.
   * `reached` retient le dû d’affluence au dernier octet passé : un tampon de réseau se vide par paquets, et attendre le suivant n’est pas de la lenteur.
   */
  function accrue(time) {
    for (const place of active) {
      if (!place.cut) continue;
      const owed = ({ graceMs, bytesPerSecond }) => Math.max(0, time - Math.max(place.checked, place.started + graceMs)) / 1000 * bytesPerSecond / together(place);
      place.due += owed(pace);
      place.crowdDue += owed(pace.crowded);
      place.checked = time;
    }
    measure(time);
    for (const place of active) if (place.bytes !== place.seen) Object.assign(place, { seen: place.bytes, reached: place.crowdDue });
  }
  const rate = ({ bytes, started }, time) => bytes / Math.max(1, time - started);
  function slowerThanCrowd(time, among = () => true) {
    const { crowded } = pace;
    accrue(time);
    return [...active].filter(place => among(place) && place.cut && time - place.started > crowded.graceMs
      && (time - place.last > crowded.silentMs || place.bytes < place.reached)).sort((left, right) => rate(left, time) - rate(right, time))[0];
  }
  function stop(place) {
    const { cut } = place;
    release(place);
    cut?.();
  }
  /** Octets partis, pour un envoi : personne d’autre ne les annonce. */
  function measure(time) {
    for (const place of active) {
      const bytes = place.measure?.();
      if (bytes > place.bytes) Object.assign(place, { bytes, last: time });
    }
  }
  function check() {
    const time = now();
    accrue(time);
    for (const place of [...active]) if (place.cut && (time - place.last > pace.silentMs || place.bytes < place.due)) stop(place);
  }
  function release(place) {
    if (!active.delete(place)) return;
    place.cut = undefined;
    if (!active.size) { clearInterval(timer); timer = undefined; }
  }
  return function take(accountId, shareId) {
    // Ceux qui céderont leur place : aucun n’est coupé avant de savoir que l’arrivant entre.
    const leaving = new Set();
    const count = (key, value) => { let found = 0; for (const place of active) if (place[key] === value && !leaving.has(place)) found++; return found; };
    // Le même compte ou le même espace attend ses propres transferts, sans couper ceux des autres.
    for (const [key, value, most] of [['accountId', accountId, account], ...shareId ? [['shareId', shareId, share]] : []]) {
      if (count(key, value) < most) continue;
      const slowest = yields && slowerThanCrowd(now(), place => place[key] === value && !leaving.has(place));
      if (!slowest) throw busy();
      leaving.add(slowest);
    }
    if (active.size - leaving.size >= total) {
      const slowest = slowerThanCrowd(now(), place => !leaving.has(place));
      if (!slowest) throw busy();
      leaving.add(slowest);
    }
    for (const place of leaving) stop(place);
    const started = now();
    const place = { accountId, shareId, started, last: started, bytes: 0, seen: 0, checked: started, due: 0, crowdDue: 0, reached: 0, cut: undefined };
    active.add(place);
    timer ??= setInterval(check, checkMs).unref();
    const free = () => release(place);
    return Object.assign(free, {
      moved(bytes) { if (bytes > 0) { place.bytes += bytes; place.last = now(); } },
      /** Le débit ne se juge qu’à partir d’ici : avant, l’attente vient du serveur. */
      cutWith(cut, measure) { if (active.has(place)) { place.started = place.last = place.checked = now(); Object.assign(place, { cut, measure }); } },
    });
  };
}

/** Envoie `body` en gardant la place jusqu’au dernier octet. L’envoi par parts et la mémoire appartiennent à response-progress.mjs ; seul le débit se juge ici. */
export function sendSteadily(response, body, place) {
  // La réponse n’a pas encore de connexion quand une demande précédente, sur la même, n’est pas finie ; « close » peut alors ne venir que de la connexion.
  const { socket } = response.req;
  const finish = () => {
    socket.off('close', finish);
    response.off('close', finish);
    response.off('finish', finish);
    place();
  };
  response.once('close', finish);
  response.once('finish', finish);
  socket.once('close', finish);
  if (response.destroyed || socket.destroyed) return finish(); // Partie pendant une attente : « close » est déjà passé et ne reviendra pas.
  const gone = () => socket.bytesWritten - socket.writableLength;
  const first = gone();
  place.cutWith(() => socket.destroy(), () => gone() - first);
  response.end(body);
}
