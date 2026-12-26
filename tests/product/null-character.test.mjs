/** Un caractère nul arrive d’un texte collé depuis un terminal ou un tableur ; PostgreSQL ne l’admet dans aucun texte. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { boardObject, boardWithRoles, creation } from '../support/board-roles.mjs';
import { request } from './support.mjs';

test('un texte qui contient un caractère nul s’enregistre, se relit et se cherche', async t => {
  const f = await boardWithRoles(t);
  const live = await f.open(f.owner);
  for (const type of ['sticky', 'text', 'rect', 'frame', 'card']) {
    const object = boardObject(type, { text: `Avant\0après ${type}` });
    const answer = await live.write(creation(object));
    assert.equal(answer.type, 'op', `${type} : ${answer.code}`);
    assert.match((await f.objects()).find(({ id }) => id === object.id).text, /^Avant.après /su);
  }
  const said = { text: 'Avis\0suite', requestId: randomUUID() };
  const { status, data } = await f.call(f.owner, '/comments', 'POST', said);
  assert.equal(status, 201, data.code);
  assert.match(data.comment.text, /^Avis.suite$/su);
  const again = await f.call(f.owner, '/comments', 'POST', said);
  assert.equal(again.data.comment?.id, data.comment.id, 'le même envoi, répété');
  for (const query of ['Avant', '\0', 'a\0b']) {
    const found = await request(f.url, '/api/search', { cookie: f.owner.cookie, method: 'POST', body: { query }, headers: { 'X-Canevif-Account': f.owner.id } });
    assert.equal(found.status, 200, JSON.stringify(query));
    if (query === 'Avant') assert.ok(found.data.results.length);
  }
  assert.equal((await f.call(f.owner, '/versions', 'POST', { name: 'Relevé' })).status, 201);
  assert.equal((await f.call(f.owner, '/duplicate', 'POST', { name: 'Copie' })).status, 201);
});
