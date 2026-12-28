import assert from 'node:assert/strict';
import test from 'node:test';
import { comesBack } from '../../server/live-workshops.mjs';
import { cutText, voteText } from '../../server/voting-objects.mjs';
import { cleanVisitorName } from '../../server/visitor-identity.mjs';
import { materializeActivity } from '../../server/activity-materialization.mjs';

test('une page qui coupe elle-même une liaison morte garde sa place ; un départ voulu, non', () => {
  assert.equal(comesBack(4006), true);
  for (const code of [1000, 1001, 1005, 4000, 4007]) assert.equal(comesBack(code), false);
});

test('le texte d’un vote ne coupe jamais un émoji et nomme une image par son texte alternatif', () => {
  assert.equal(cutText(`${'a'.repeat(498)}👩‍💻`, 500), 'a'.repeat(498));
  assert.equal(cutText('Priorité', 500), 'Priorité');
  assert.equal(cutText(`${'a'.repeat(499)}bc`, 500), `${'a'.repeat(499)}b`);
  assert.equal(voteText({ type: 'image', imageAlt: 'Plan  du site' }), 'Plan du site');
  assert.equal(voteText({ type: 'image', imageAlt: null }), '');
});

test('un nom de visiteur garde un émoji composé, sans laisser passer de signe invisible', () => {
  assert.equal(cleanVisitorName('Léa 👩‍💻'), 'Léa 👩‍💻');
  assert.equal(cleanVisitorName('A\u200dda\u200b'), 'A da');
  assert.equal(cleanVisitorName('👩\u200d'), '👩');
});

test('la grille d’une activité donne la place des réponses longues', () => {
  const activity = label => ({ kind: 'text', prompt: 'Pourquoi ?', settings: {}, active: false, results: { responseCount: 1, entries: [{ label, count: 1 }] } });
  const grid = label => materializeActivity(activity(label), { format: 'table', x: 0, y: 0, requestId: crypto.randomUUID() })[0].object;
  const [short, long] = [grid('Oui'), grid('Une réponse bien plus longue '.repeat(12).trim())];
  assert.equal(short.h, 62 * 4);
  assert.ok(long.w > short.w && long.h > short.h * 2);
});
