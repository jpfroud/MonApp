import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createDelay, createDelays, createTrack } from '../../src/live-playback/track.ts';
import { revealedPoints } from '../../src/live-playback/laser.ts';
import { fluidity } from '../browser/fluidity.mjs';

const between = (from, to, share) => from + (to - from) * share;
/** Suite reproductible : la gigue de chaque essai est la même à chaque passage. */
const random = seed => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

/**
 * Une main dont la place à l’heure t est `hand(t)`, envoyée toutes les 42 ms, reçue `delay()` ms plus tard et dessinée à `hz`.
 * L’horloge d’en face avance de `clock` ms sur celle de la page. Rend l’heure et la place de chaque image.
 */
function play({ hand, until, hz, delay = () => 20, clock = 5000, sends = () => true }) {
  const messages = [];
  let free = 0;
  for (let time = 0; time <= until; time += 42) if (sends(time)) messages.push({ at: time + clock, value: hand(time), arrival: free = Math.max(free, time + delay()) });
  let track;
  const frames = [];
  for (let now = 0; now <= until + 1000; now += 1000 / hz) {
    for (; messages.length && messages[0].arrival <= now; messages.shift()) {
      const { at, value, arrival } = messages[0];
      if (track) track.push(value, at, arrival);
      else track = createTrack(value, at, between);
    }
    if (track) frames.push({ now, value: track.step(now), moving: track.moving });
  }
  return frames;
}
function speeds(frames, from, to) {
  const kept = frames.filter(({ now }) => now >= from && now <= to);
  return kept.slice(1).map(({ now, value }, index) => (value - kept[index].value) / (now - kept[index].now));
}

test('une vitesse constante reste constante, à toute fréquence d’écran, et le retard suit la gigue', () => {
  const hand = time => time * 0.9;
  for (const hz of [30, 60, 120, 144]) {
    for (const [jitter, uneven, longest] of [[0, 0.02, 75], [15, 0.06, 95], [40, 0.12, 125]]) {
      const chance = random(7);
      const frames = play({ hand, until: 6000, hz, delay: () => 20 + chance() * jitter });
      const steady = speeds(frames, 2500, 5900);
      const steps = steady.slice(1).map((speed, index) => Math.abs(speed - steady[index]));
      const change = steps.reduce((total, step) => total + step, 0) / steps.length / 0.9;
      assert.ok(change < uneven, `${hz} Hz, gigue ${jitter} : ${change}`);
      const lags = frames.filter(({ now }) => now > 2500 && now < 5900).map(({ now, value }) => now - value / 0.9);
      const lag = lags.reduce((total, value) => total + value, 0) / lags.length;
      assert.ok(lag < longest, `${hz} Hz, gigue ${jitter} : ${lag} ms de retard`);
    }
  }
});

test('ni l’arrêt ni le demi-tour ne se dépassent, et rien ne bouge plus ensuite', () => {
  const chance = random(3);
  const hand = time => time < 1000 ? time : time < 1600 ? 2000 - time : 400;
  const frames = play({ hand, until: 3000, hz: 60, delay: () => 20 + chance() * 30 });
  assert.ok(Math.max(...frames.map(({ value }) => value)) <= 1000);
  const after = frames.filter(({ now }) => now > 1300);
  assert.ok(Math.min(...after.map(({ value }) => value)) >= 400);
  assert.deepEqual(frames.at(-1), { now: frames.at(-1).now, value: 400, moving: false });
});

test('une main arrêtée puis relancée ne glisse pas pendant l’arrêt, et une longue absence ne se traverse pas', () => {
  const paused = play({ hand: time => time < 500 ? time : 500 + Math.max(0, time - 1100), until: 2500, hz: 60, sends: time => time < 540 || time > 1100 });
  const rest = paused.filter(({ now }) => now > 700 && now < 1100).map(({ value }) => value);
  assert.equal(new Set(rest).size, 1, 'immobile pendant la pause');
  const away = play({ hand: time => time < 500 ? 0 : 5000, until: 3000, hz: 60, sends: time => time < 500 || time > 2000 });
  assert.deepEqual([...new Set(away.map(({ value }) => value))], [0, 5000]);
});

test('un onglet revenu au premier plan reprend au présent, et une autre horloge ne fige rien', () => {
  const track = createTrack(0, 1000, between);
  // Quatre secondes de messages arrivés sans qu’une image se dessine.
  for (let time = 42; time <= 4200; time += 42) track.push(time, 1000 + time, time + 20);
  const back = track.step(4225);
  assert.ok(back > 4000 && back <= 4200, String(back));
  // Le serveur suivant a démarré plus tard : son horloge repart de presque rien.
  for (let time = 4242; time <= 6000; time += 42) { track.push(time, time - 4200, time + 20); track.step(time + 20); }
  const shown = track.step(6020);
  assert.ok(shown > 5850, String(shown));
});

test('un accident isolé du réseau n’allonge pas durablement le retard', () => {
  const delay = createDelay();
  for (let index = 0; index < 40; index++) delay.heard(60 + index % 5);
  delay.heard(400);
  assert.equal(delay.value, 64);
  delay.heard(90);
  assert.equal(delay.value, 90, 'une seconde attente longue compte');
});

test('un tracé du laser se découvre point par point, puis tout entier', () => {
  const track = createTrack(0, 0, between);
  track.push(4, 40, 100);
  const points = Array.from({ length: 5 }, (_, index) => ({ x: index * 10, y: 0 }));
  const shown = now => revealedPoints(points, { from: 0, track }, now).at(-1).x;
  assert.equal(shown(100), 0);
  assert.ok(shown(120) > 10 && shown(120) < 35);
  assert.equal(shown(400), 40);
  assert.equal(revealedPoints(points, undefined, 0), points);
});

test('une rafale à la même heure ne perd pas la dernière place', () => {
  const track = createTrack(0, 1000, between);
  for (const value of [1, 2, 3, 4, 5, 6]) track.push(value, 1000, 1010);
  assert.equal(track.target, 6);
  track.push(7, 400, 1012);
  assert.equal(track.target, 7, 'une heure un peu plus ancienne ne cache pas la place arrivée en dernier');
  for (let now = 1010; now <= 1600; now += 16) track.step(now);
  assert.equal(track.step(1700), 7);
  assert.equal(track.moving, false);
});

test('le geste d’une personne au réseau lent ne ralentit pas celui des autres', () => {
  const next = createDelays();
  const [slow, first, second] = [next(), next(), next()];
  for (let index = 0; index < 20; index++) { slow.heard(1960); first.heard(60); second.heard(62); }
  assert.deepEqual([slow.value, first.value, second.value], [1960, 60, 62]);
  assert.equal(next().value, 62, 'un geste neuf part du retard habituel');
  const guessed = createDelay(1900);
  for (let index = 0; index < 7; index++) guessed.heard(60);
  assert.equal(guessed.value, 60, 'une mauvaise supposition s’oublie après six mesures');
});

test('la fin d’un geste resté immobile avant d’être lâché se rejoue, sans saut', () => {
  const now = performance.now();
  const track = createTrack(0, 5000, between);
  track.push(10, 5042, now - 3000);
  for (let time = now - 3000; time < now; time += 16) track.step(time);
  track.finish(110, 100);
  assert.equal(track.moving, true);
  const shown = track.step(performance.now() + 30);
  assert.ok(shown > 10 && shown < 100, String(shown));
  for (let time = 30; time < 500; time += 16) track.step(now + time);
  assert.equal(track.step(now + 600), 110);
});

test('une heure ancienne au milieu d’un geste ne fait pas rejouer la suite au ralenti', () => {
  const track = createTrack(0, 0, between);
  for (let time = 42; time <= 420; time += 42) track.push(time, time, time + 20);
  // Une vue renvoyée telle quelle, trois secondes plus tard.
  track.push(420, 420, 3400);
  for (let time = 3500; time <= 4500; time += 42) { track.push(time, time, time + 20); track.step(time + 20); }
  const shown = track.step(4500);
  assert.ok(shown > 4400, String(shown));
});

/** Une main qui va et vient, vue 112 ms plus tard ; ses places partent toutes les 50 ms à partir de `phase`. `stall` : durée d’un arrêt de l’écran, au milieu de chaque trajet. */
function swept(phase, stall = 0) {
  const place = time => { const gone = .4 * Math.max(0, Math.min(time, 4000)) % 800; return gone < 400 ? gone : 800 - gone; };
  const hand = Array.from({ length: 501 }, (_, index) => [index * 8, place(index * 8), 0]);
  const frames = Array.from({ length: 270 }, (_, index) => {
    const time = index * 1000 / 60 - 112;
    const since = (time + 250) % 500;
    const seen = since < stall ? time - since : time;
    const sent = Math.floor((seen - phase) / 50) * 50 + phase;
    return [index * 1000 / 60, place(sent) + (place(sent + 50) - place(sent)) * (seen - sent) / 50, 0];
  });
  return fluidity(frames, hand);
}

test('la mesure ne prend pas un demi-tour pour un à-coup, mais voit un arrêt entre deux', () => {
  for (let phase = 0; phase < 50; phase += 5) {
    const { uneven, spread, stopped } = swept(phase);
    assert.ok(uneven < 0.05 && spread < 1.1 && stopped === 0, `envois décalés de ${phase} ms : ${uneven}, ${spread}, ${stopped}`);
    const stalled = swept(phase, 50);
    assert.ok(stalled.spread > 4 && stalled.stopped > 0, `arrêts non vus à ${phase} ms : ${stalled.spread}, ${stalled.stopped}`);
  }
});

test('après une longue absence, aucune image ne tombe entre les deux places, même dessinée juste après l’arrivée', () => {
  for (const after of [0, 0.1, 0.3, 0.7, 0.999, 1, 1.5, 4, 16]) {
    const track = createTrack(400, 0, (from, to, share) => from + (to - from) * share);
    track.step(20);
    track.push(-300, 1200, 1230);
    const shown = [];
    for (let now = 1230 + after; now < 1300; now += 0.25) shown.push(track.step(now));
    assert.deepEqual([...new Set(shown)].filter(place => place !== 400 && place !== -300), [], `première image ${after} ms après`);
    assert.equal(shown.at(-1), -300);
  }
});
