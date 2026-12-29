/** Objets supprimés puis remis au même instant dans deux tableaux liés l’un à l’autre, tenus par deux pods : les liens suivent, rien ne se bloque. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { serve, holder } from './pod-servers.mjs';
import { call as ask, member, ok as answered, person } from './pod-visits.mjs';
import { serviceBase } from './support.mjs';

test('original et copie remis ensemble sur deux pods : chaque copie suit encore son original', { timeout: 120_000 }, async t => {
  const base = await serviceBase(t);
  const servers = await Promise.all(['pod-a', 'pod-b'].map(name => serve(t, base.address(), name, { CANEVIF_PUBLIC_ORIGIN: 'https://canevif.test', CANEVIF_SECURE_COOKIES: '1' })));
  const owner = await person(servers[0], 'Aksel');
  const call = async (server, path, method = 'GET', body, status = 200) => (await answered(ask(server, path, { ...owner.access, method, body }), status)).data;
  const notes = ['Dans A', 'Dans B'].map(text => ({ id: randomUUID(), type: 'sticky', x: 0, y: 0, w: 160, h: 110, text }));
  const boards = [];
  const pages = [];
  for (const [index, note] of notes.entries()) {
    boards.push((await call(servers[index], '/api/boards/import', 'POST', { name: note.text, objects: [note] }, 201)).board.id);
    pages.push(await member(servers[index], boards[index], owner.cookie));
  }
  assert.deepEqual(await Promise.all(boards.map(id => holder(base, id))), ['pod-a', 'pod-b']);
  for (const index of [0, 1]) await call(servers[index], `/api/boards/${boards[index]}/synced-copies`, 'POST',
    { id: randomUUID(), sourceBoardId: boards[1 - index], sourceObjectId: notes[1 - index].id, draftScope: pages[index].scope, x: 400, y: 0 }, 201);
  const scenes = await Promise.all(boards.map(async (id, index) => (await call(servers[index], `/api/boards/${id}`)).objects));
  async function write(index, operation) {
    const op = { id: randomUUID(), ...operation };
    const page = pages[index];
    const answer = page.next(message => message.op?.id === op.id || message.opId === op.id || message.operations?.some(entry => entry.op.id === op.id));
    page.send({ type: 'op', op, draftScope: page.scope });
    const message = await answer;
    assert.notEqual(message.type, 'error', message.code);
  }
  for (let round = 0; round < 10; round++) {
    await Promise.all([0, 1].map(async index => {
      for (const { id } of scenes[index]) await write(index, { kind: 'delete', objectId: id });
      for (const object of scenes[index]) await write(index, { kind: 'create', object });
    }));
  }
  for (const index of [0, 1]) {
    const { copies: [copy] } = await call(servers[1 - index], `/api/boards/${boards[index]}/synced-copies`);
    assert.equal(copy.content?.text, notes[1 - index].text);
  }
});
