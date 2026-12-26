/**
 * Mesure, image par image, ce qu’une page montre du geste d’une autre personne : régularité de la vitesse et retard sur la main.
 * Même grandeur que sur les vidéos du propriétaire : la distance parcourue entre deux images.
 */

/** À poser avant l’ouverture de la page qui regarde. `hz` remplace la cadence de l’écran ; sans lui, celle du navigateur. */
export function watchFrames(page, { hz } = {}) {
  return page.addInitScript(cadence => {
    const log = window.fluidity = { frames: [], costs: [], requested: 0, read: undefined, active: false, paused: false };
    const native = window.requestAnimationFrame.bind(window);
    let waiting = new Map();
    let sequence = 0;
    const epoch = performance.timeOrigin;
    const play = time => {
      // Un onglet en arrière-plan ne dessine plus.
      if (log.paused) return;
      const started = performance.now();
      const callbacks = [...waiting];
      waiting = new Map();
      for (const [, callback] of callbacks) callback(time);
      if (!log.active) return;
      log.costs.push(performance.now() - started);
      const { clientWidth = 0, clientHeight = 0 } = document.querySelector('[data-testid="board-canvas"]') ?? {};
      const [x, y] = log.read?.() ?? log.cursor ?? [NaN, NaN];
      log.frames.push([epoch + time, x - clientWidth / 2, y - clientHeight / 2]);
    };
    if (cadence) {
      let next = performance.now();
      const beat = () => { next = Math.max(next + 1000 / cadence, performance.now() - 50); play(performance.now()); setTimeout(beat, Math.max(0, next - performance.now())); };
      setTimeout(beat, 0);
      window.requestAnimationFrame = callback => { log.requested++; waiting.set(++sequence, callback); return sequence; };
      window.cancelAnimationFrame = id => { waiting.delete(id); };
    } else {
      window.requestAnimationFrame = callback => { log.requested++; return native(callback); };
      // Ce relevé passe avant le dessin de l’image : il lit donc la précédente, à qui il rend son heure.
      let drawn;
      const watch = time => { native(watch); if (log.active && drawn !== undefined) play(drawn); drawn = time; };
      native(watch);
    }
    const prototype = CanvasRenderingContext2D.prototype;
    const { drawImage, clearRect, lineTo } = prototype;
    const overlay = context => context.canvas.getAttribute('aria-hidden') === 'true' && context.canvas.classList.contains('canevif-canvas__surface');
    // Le curseur d’une autre personne est la seule image posée sur la couche des curseurs.
    prototype.drawImage = function (...args) {
      if (overlay(this)) log.cursor = [args[1] + 2, args[2] + 2];
      return Reflect.apply(drawImage, this, args);
    };
    // La tête du laser : le dernier point tracé sur cette couche.
    prototype.lineTo = function (...args) {
      if (overlay(this)) log.laser = args;
      return Reflect.apply(lineTo, this, args);
    };
    // Un curseur effacé et pas redessiné n’est plus à l’écran.
    prototype.clearRect = function (...args) {
      if (overlay(this)) log.cursor = undefined;
      return Reflect.apply(clearRect, this, args);
    };
  }, hz);
}

/** Relève aussi le premier point rose de la ligne du milieu : un objet qui bouge, ou un tableau qui défile. */
export const watchPink = page => page.evaluate(() => {
  const canvas = document.querySelector('[data-testid="board-canvas"]');
  const context = canvas.getContext('2d');
  // Ses pixels se lisent de la même façon ; seule leur copie à l’écran, lente sans carte graphique, est épargnée.
  canvas.style.visibility = 'hidden';
  window.fluidity.read = () => {
    const ratio = canvas.width / canvas.clientWidth;
    const { data } = context.getImageData(0, Math.floor(canvas.height / 2), canvas.width, 1);
    for (let index = 0; index < data.length; index += 4) if (data[index] > 230 && data[index + 1] < 140 && data[index + 2] < 190) return [index / 4 / ratio, canvas.clientHeight / 2];
    return [NaN, NaN];
  };
});

/** Relève la tête du pointeur laser plutôt que le curseur. */
export const watchLaser = page => page.evaluate(() => { window.fluidity.read = () => window.fluidity.laser ?? [NaN, NaN]; });
export const record = page => page.evaluate(() => { Object.assign(window.fluidity, { frames: [], costs: [], active: true }); });
export const recorded = page => page.evaluate(() => { window.fluidity.active = false; return window.fluidity.frames; });

/**
 * Déplace la main sur le tableau, dans la page même : un événement toutes les 8 ms, sans l’aller-retour du pilote.
 * Rend les places de la main, depuis le milieu du canevas, avec leur heure.
 */
export function moveHand(page, { kind, speed, duration, radius = 180, button = false, from = [0, 0], pause = 0 }) {
  return page.getByTestId('board-canvas').evaluate((surface, { kind, speed, duration, radius, button, from, pause }) => new Promise(resolve => {
    const { left, top, width, height } = surface.getBoundingClientRect();
    const captures = new Set();
    if (button) {
      surface.setPointerCapture = id => captures.add(id);
      surface.hasPointerCapture = id => captures.has(id);
      surface.releasePointerCapture = id => captures.delete(id);
    }
    const hand = [];
    const places = {
      circle: time => [radius * Math.cos(speed * time / radius / 1000), radius * Math.sin(speed * time / radius / 1000)],
      line: time => [speed * time / 1000, 0],
      // Aller et retour réguliers : la même distance par image, sauf aux demi-tours.
      sweep: time => { const [span, gone] = [4 * radius, speed * time / 1000]; const at = gone % (2 * span); return [(at < span ? at : 2 * span - at) - span / 2, 0]; },
      corner: time => { const gone = speed * time / 1000; return [Math.min(gone, 2 * radius) - radius, Math.max(0, Math.min(gone - 2 * radius, radius)) - radius / 2]; },
    };
    const send = (type, time) => {
      const [x, y] = places[kind](time);
      const place = [width / 2 + from[0] + x, height / 2 + from[1] + y];
      surface.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, composed: true, pointerId: 1, pointerType: 'mouse', isPrimary: true,
        clientX: left + place[0], clientY: top + place[1], button: type === 'pointermove' ? -1 : 0, buttons: button && type !== 'pointerup' ? 1 : 0 }));
      if (type === 'pointermove') hand.push([performance.timeOrigin + performance.now(), place[0] - width / 2, place[1] - height / 2]);
    };
    if (button) send('pointerdown', 0);
    const start = performance.now() + pause;
    const clock = setInterval(() => {
      const time = performance.now() - start;
      if (time < 0) return;
      send('pointermove', Math.min(time, duration));
      if (time < duration) return;
      clearInterval(clock);
      if (button) send('pointerup', duration);
      resolve(hand);
    }, 8);
  }), { kind, speed, duration, radius, button, from, pause });
}

const quantile = (values, share) => [...values].sort((a, b) => a - b)[Math.min(values.length - 1, Math.floor(values.length * share))];
const mean = values => values.reduce((total, value) => total + value, 0) / values.length;
const rounded = value => Math.round(value * 100) / 100;

function handAt(hand, time) {
  let index = hand.findIndex(([at]) => at >= time);
  if (index < 0) index = hand.length - 1;
  if (!index) return hand[0].slice(1);
  const [before, after] = [hand[index - 1], hand[index]];
  const share = Math.min(1, (time - before[0]) / (after[0] - before[0] || 1));
  return [before[1] + (after[1] - before[1]) * share, before[2] + (after[2] - before[2]) * share];
}

/** Les places partent toutes les 50 ms ; s’y ajoutent une image et l’erreur sur le retard. */
const turnMargin = 75;

/** Heures où la main repart d’un coup en arrière. Deux relevés de part et d’autre peuvent être à la même place : elle ne compte pas. */
function turnsBack(hand) {
  const turns = [];
  let last;
  for (let index = 1; index < hand.length; index++) {
    const [[before, x, y], [, nextX, nextY]] = [hand[index - 1], hand[index]];
    const step = [nextX - x, nextY - y];
    if (Math.hypot(...step) < 1e-6) continue;
    if (last && last[0] * step[0] + last[1] * step[1] < 0) turns.push(before);
    last = step;
  }
  return turns;
}

/**
 * Régularité et retard d’un mouvement à vitesse constante, hors début et fin, et hors demi-tours : entre une place envoyée juste avant
 * et une juste après, le trait droit est presque immobile pendant trois images. Selon l’instant des envois, un rejeu parfait semblait s’arrêter.
 * `uneven` : écart moyen de vitesse d’une image à la suivante, en part de la vitesse. `spread` : rapport entre images rapides et lentes.
 * `lag` : retard, en ms, qui rapproche le mieux ce qui se voit de la main ; `off` : ce qui les sépare encore, en pixels.
 */
export function fluidity(frames, hand, { settle = 500, steps = 24 } = {}) {
  const [from, until] = [hand[0][0] + settle, hand.at(-1)[0] - 50];
  const shown = frames.filter(([time, x]) => time >= from && time <= until && Number.isFinite(x));
  let best = { off: Infinity, lag: 0 };
  for (let lag = 0; lag <= 500; lag += 2) {
    const off = mean(shown.map(([time, x, y]) => { const [handX, handY] = handAt(hand, time - lag); return Math.hypot(handX - x, handY - y); }));
    if (off < best.off) best = { off, lag };
  }
  const turns = turnsBack(hand).map(time => time + best.lag);
  const speeds = [];
  const changes = [];
  const distances = [];
  let last;
  for (let index = 1; index < shown.length; index++) {
    const [[before, x, y], [time, nextX, nextY]] = [shown[index - 1], shown[index]];
    if (time - before < 1) continue;
    distances.push(Math.hypot(nextX - x, nextY - y));
    if (turns.some(turn => time > turn - turnMargin && before < turn + turnMargin)) { last = undefined; continue; }
    const speed = distances.at(-1) / (time - before);
    speeds.push(speed);
    if (last !== undefined) changes.push(Math.abs(speed - last));
    last = speed;
  }
  const average = mean(speeds);
  return { images: shown.length, uneven: rounded(mean(changes) / average),
    spread: rounded(quantile(speeds, .95) / Math.max(1e-3, quantile(speeds, .05))), stopped: rounded(speeds.filter(speed => speed < average / 10).length / speeds.length),
    lag: best.lag, off: rounded(best.off), pixels: distances.slice(20, 20 + steps).map(Math.round).join(' ') };
}
