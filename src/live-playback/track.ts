/**
 * Rejoue à vitesse régulière ce qu’une autre personne a fait, à partir de places reçues par à-coups.
 *
 * Chaque place porte l’heure du geste. La page les relit à cette allure, avec juste assez de retard pour que la suivante soit
 * arrivée à temps : ce retard se mesure sur les dernières places reçues et suit la gigue du réseau. Entre deux places, le chemin est
 * droit : il ne dépasse ni un arrêt, ni un virage. Tout dépend de l’heure, jamais du nombre d’images.
 */

/** Sans envoi depuis plus longtemps, la main s’était arrêtée : le mouvement reprend juste avant la place suivante. */
const pause = 150;
const restart = 45;
/** Après une telle absence, aucun chemin ne relie les deux places. */
const absence = 1000;
/** Au-delà de ce retard, la page saute au présent plutôt que de rejouer le passé : onglet revenu, réseau rétabli. */
const tooLate = 600;
/** Le retard se corrige en changeant un peu l’allure, sans saut. */
const correction = 300;
const [slowest, fastest] = [0.6, 2];
const clockJump = 2000;
const kept = 48;
const samplesKept = 64;
/** Mesures après lesquelles un retard repris d’un autre geste ne compte plus. */
const learned = 6;

/**
 * Retard de lecture : l’attente la plus longue vue récemment entre une place et l’arrivée de la suivante, hors accident isolé.
 * Il contient l’écart entre les deux horloges, qui n’a donc pas à être connu.
 * `usual` : retard d’un geste précédent, qui sert le temps d’en mesurer un.
 */
export function createDelay(usual?: number) {
  const waits = usual === undefined ? [] : [usual];
  let guessed = usual !== undefined;
  let current = usual ?? 0;
  return {
    heard(wait: number) {
      // Autre serveur, ou page restée figée : ce qui précède ne dit plus rien.
      if (Math.abs(wait - current) > clockJump) waits.length = 0;
      waits.push(wait);
      if (guessed && waits.length > learned) { waits.shift(); guessed = false; }
      if (waits.length > kept) waits.shift();
      const sorted = [...waits].sort((first, second) => second - first);
      current = sorted[waits.length >= 24 ? 1 : 0];
    },
    get value() { return current; },
  };
}
export type Delay = ReturnType<typeof createDelay>;

/**
 * Un retard par geste, qui part du retard habituel des derniers. Commun à tous, il laisserait une seule personne au réseau lent, ou à
 * l’heure faussée, ralentir les gestes de toutes les autres.
 */
export function createDelays() {
  const recent: Delay[] = [];
  return () => {
    const usual = recent.map(({ value }) => value).sort((first, second) => first - second)[Math.floor((recent.length - 1) / 2)];
    const delay = createDelay(usual);
    recent.push(delay);
    if (recent.length > 5) recent.shift();
    return delay;
  };
}

export interface Track<T> {
  /** Une place à l’heure `at` de la personne, arrivée à l’heure `arrival` de cette page. */
  push: (value: T, at: number, arrival: number) => void;
  /** Ajoute la fin du chemin, que cette page connaît déjà : elle ne dit rien du réseau. */
  finish: (value: T, duration: number) => void;
  /** Avance jusqu’à l’heure `now` et rend la place à montrer. */
  step: (now: number) => T;
  /** Dernière place reçue. */
  readonly target: T;
  /** Faux dès que tout est montré : plus rien à dessiner avant la prochaine place. */
  readonly moving: boolean;
}

export function createTrack<T>(first: T, startedAt: number, mix: (from: T, to: T, share: number) => T, delay: Delay = createDelay()): Track<T> {
  let samples: { at: number; value: T; jump?: boolean }[] = [{ at: startedAt, value: first }];
  let played = startedAt;
  let steppedAt = 0;
  const last = () => samples[samples.length - 1];

  return {
    get target() { return last().value; },
    get moving() { return played < last().at; },
    push(value, at, arrival) {
      const previous = last();
      let gap = at - previous.at;
      // Heure à peine plus ancienne (rafale après un gel, autre onglet) : l’ordre d’arrivée fait foi, la dernière place n’est jamais perdue.
      const timed = gap > 0;
      if (gap <= 0 && gap > -clockJump) { gap = 1; at = previous.at + 1; }
      if (gap <= 0) {
        // Horloge repartie d’ailleurs : la page parle maintenant à un autre serveur.
        delay.heard(arrival - at);
        samples = [{ at, value }];
        played = at;
        return;
      }
      const resting = played >= previous.at;
      let from = previous.at;
      if (gap > pause) {
        from = at - (gap > absence ? 1 : restart);
        samples.push({ at: from, value: previous.value });
      }
      // Une heure ancienne ne dit rien du réseau : la compter ferait rejouer la suite au ralenti.
      if (timed) delay.heard(arrival - from);
      samples.push({ at, value, jump: gap > absence });
      if (samples.length > samplesKept) samples = samples.slice(-samplesKept);
      if (!resting) return;
      steppedAt = arrival;
      if (gap > pause) played = Math.min(from, Math.max(played, arrival - delay.value));
    },
    finish(value, duration) {
      const { at, value: resting } = last();
      if (played >= at) {
        // La main s’était arrêtée : la fin part de maintenant, sinon elle passerait pour un vieux retard et sauterait.
        steppedAt = performance.now();
        played = Math.max(at, steppedAt - delay.value);
        samples.push({ at: played, value: resting });
      }
      samples.push({ at: last().at + duration, value });
    },
    step(now) {
      const wanted = now - delay.value;
      const elapsed = Math.max(0, now - steppedAt);
      // Ce qui manquerait encore en avançant d’autant que l’heure.
      const late = wanted - played - elapsed;
      if (wanted - played > tooLate) played = wanted;
      else played += elapsed * Math.min(fastest, Math.max(slowest, 1 + late / correction));
      steppedAt = Math.max(steppedAt, now);
      played = Math.min(played, last().at);
      let index = samples.length - 1;
      while (index > 0 && samples[index - 1].at > played) index--;
      if (index > 1) { samples = samples.slice(index - 1); index = 1; }
      if (!index) return samples[0].value;
      const [from, to] = [samples[index - 1], samples[index]];
      // Après une absence, il saute : aucune image ne tombe en chemin.
      if (to.jump && played < to.at) return from.value;
      return played >= to.at ? to.value : mix(from.value, to.value, Math.max(0, (played - from.at) / (to.at - from.at)));
    },
  };
}
