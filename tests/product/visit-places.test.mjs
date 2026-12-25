/** Chercher le tableau d’une visite ne fait pas attendre la base à chaque demande (lot 44, étape D6). */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createVisitPlaces } from '../../server/visit-places.mjs';

test('une visite se relit une fois par seconde ; les témoins inconnus se comptent par adresse', () => {
  let time = 0;
  let reads = 0;
  const boards = new Map([['visite', 'tableau']]);
  const places = createVisitPlaces(guest => { reads++; return boards.get(guest); }, { now: () => time });
  for (let turn = 0; turn < 500; turn++) assert.equal(places.find('visite', 'une'), 'tableau');
  assert.equal(reads, 1);
  boards.clear();
  time = 1001;
  assert.equal(places.find('visite', 'une'), undefined);
  for (let turn = 0; turn < 1199; turn++) assert.equal(places.find(`inventé ${turn}`, 'une'), undefined);
  assert.throws(() => places.find('un de plus', 'une'), { status: 429 });
  assert.equal(places.find('ailleurs', 'autre'), undefined);
  boards.set('autre visite', 'tableau');
  assert.equal(places.find('autre visite'), 'tableau');
  time = 2500;
  assert.equal(places.find('autre visite', 'une'), 'tableau', 'une visite connue passe malgré les témoins inventés');
  assert.equal(places.find('déjà compté'), undefined);
  time = 62_000;
  assert.equal(places.find('une minute après', 'une'), undefined);
});
