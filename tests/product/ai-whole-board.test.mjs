import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { boardParts, closestFirst, fittedNotes, gatheredNotes, inReadingOrder } from '../../server/ai/whole-board.mjs';
import { estimatedTokens } from '../../server/ai/text.mjs';
import { designate } from './support.mjs';
import { code, everyKind, fixture, note } from './ai-board.mjs';
import { contentsOf } from './fake-llm.mjs';

const report = { synthese: [{ texte: 'Le prix <b>gêne</b>', n: [1, 99] }], decisions: [{ texte: 'Baisser le prix' }], actions: [{ texte: 'Ana appelle le fournisseur', n: [2] }] };
const said = body => body.messages[1].content;
const gathering = body => said(body).includes('sont une partie d');
/** Un faux modèle qui relève le premier objet de chaque partie, puis réunit. */
const reader = final => body => gathering(body) ? `- Relevé de ${contentsOf(body)[0].texte.slice(0, 12)} [${contentsOf(body)[0].n}]\n- Sans renvoi\n- D’une autre partie [${contentsOf(body)[0].n + 5000}]` : final;
const many = count => Array.from({ length: count }, (_, index) => note(`n${String(index).padStart(4, '0')}`, `Idée ${index} ${'mot '.repeat(60)}`, (index % 20) * 200, Math.floor(index / 20) * 240));
const small = { CANEVIF_AI_CONTEXT_TOKENS: '4096', CANEVIF_AI_OUTPUT_TOKENS: '512' };

test('le compte rendu lit tout le tableau, renvoie aux objets et prend les totaux des votes au tableau', async t => {
  const f = await fixture(t, { objects: [note('b', 'Le prix gêne', 200), note('a', 'Bonjour', 0), note('vide', '', 400)], answer: () => JSON.stringify(report) });
  const id = randomUUID();
  await f.ok(f.owner, `${f.at}/voting`, 'POST', { action: 'start', id, name: 'Priorités', votes: 2, closers: 'editors', kinds: ['sticky'], objectIds: null });
  await f.ok(f.editor, `${f.at}/voting`, 'POST', { action: 'vote', id, expectedVersion: 0, votes: ['b', 'b'] });
  // Un vote ouvert ne dit rien.
  await f.ask(f.editor, 'report');
  assert.doesNotMatch(JSON.stringify(contentsOf(f.llm.calls[0].body)), /voix/u);
  await f.ok(f.owner, `${f.at}/voting`, 'POST', { action: 'close', id });
  const { result } = await f.ask(f.editor, 'report');
  assert.deepEqual(result, { read: 2, total: 2, votes: [{ name: 'Priorités', results: [{ id: 'b', count: 2 }] }],
    report: { summary: [{ text: 'Le prix gêne', sources: ['a'] }], decisions: [{ text: 'Baisser le prix', sources: [] }], actions: [{ text: 'Ana appelle le fournisseur', sources: ['b'] }] } });
  assert.deepEqual(contentsOf(f.llm.calls[1].body), [{ n: 1, type: 'post-it', texte: 'Bonjour' }, { n: 2, type: 'post-it', texte: 'Le prix gêne', voix: { Priorités: 2 } }]);
  assert.doesNotMatch(JSON.stringify(f.llm.calls.map(({ body }) => body)), /Secret|example\.test/u);
  assert.equal((await f.ask(f.reader, 'report')).status, 403);
  assert.equal((await f.ask(f.editor, 'report', ['a'])).status, 400);
});

test('ni étape masquée, ni copie liée, ni vote sur un objet masqué ; leur nombre ne se devine pas', async t => {
  const f = await fixture(t, { objects: [note('a', 'Visible'), { id: 'zone', type: 'frame', text: 'Surprise', x: 1000, y: 0, w: 400, h: 400 }, { ...note('cache', 'Contenu masqué', 1050, 100), frameParentId: 'zone' }],
    answer: body => JSON.stringify(report).replace('99', String(contentsOf(body).length)) });
  const id = randomUUID();
  await f.ok(f.owner, `${f.at}/voting`, 'POST', { action: 'start', id, name: 'Tri', votes: 1, closers: 'editors', kinds: ['sticky'], objectIds: null });
  await f.ok(f.owner, `${f.at}/voting`, 'POST', { action: 'vote', id, expectedVersion: 0, votes: ['cache'] });
  await f.ok(f.owner, `${f.at}/voting`, 'POST', { action: 'close', id });
  const { revision: observedRevision, draftScope } = await f.ok(f.owner, f.at);
  const plan = `${f.at}/presentation-outline`;
  const { outline } = await f.ok(f.owner, plan, 'GET', undefined, everyKind);
  const added = await f.ok(f.owner, plan, 'PATCH', { action: 'add', objectId: 'zone', kind: 'frame', observedRevision, expectedVersion: outline.version, draftScope }, everyKind);
  await f.ok(f.owner, `${plan}/covers`, 'PATCH', { action: 'hide', objectId: 'zone', generation: added.outline.steps[0].generation, draftScope });
  const other = await f.ok(f.owner, '/api/boards/import', 'POST', { name: 'Ailleurs', objects: [note('source', 'Secret ailleurs')] });
  await f.ok(f.owner, `${f.at}/synced-copies`, 'POST', { id: randomUUID(), sourceBoardId: other.board.id, sourceObjectId: 'source', draftScope, x: 2000, y: 0 });
  for (const [feature, options] of [['report', {}], ['question', { prompt: 'Quelle surprise ?' }]]) {
    const { result } = await f.ask(f.editor, feature, undefined, options);
    assert.deepEqual([result.read, result.total, result.skipped, result.votes ?? []], [1, 1, undefined, []]);
  }
  assert.doesNotMatch(JSON.stringify(f.llm.calls), /masqué|Surprise|Secret ailleurs|Tri/u);
  await designate(f.app.url, f.board.id, f.owner, f.editor);
  assert.equal((await f.ask(f.editor, 'report')).result.total, 3);
  await f.ok(f.owner, `${f.at}/private-workshop`, 'POST', { action: 'start', anonymous: true, allowOthersToClose: false });
  const sent = f.llm.calls.length;
  assert.equal(code(await f.ask(f.owner, 'question', undefined, { prompt: 'Quoi ?' })), '409 ai_private_round');
  assert.equal(f.llm.calls.length, sent);
});

test('un grand tableau se lit en plusieurs parties, et ce qui reste se dit', async t => {
  const f = await fixture(t, { objects: many(300), env: small, answer: reader(JSON.stringify(report)) });
  const { result, events } = await f.ask(f.editor, 'report');
  assert.equal(result.total, 300);
  assert.ok(result.read > 50 && result.read < 300, String(result.read));
  assert.equal(f.llm.calls.length, 9);
  assert.deepEqual(events.filter(({ type }) => type === 'progress').map(({ step, steps }) => [step, steps]), Array.from({ length: 9 }, (_, index) => [index + 1, 9]));
  const parts = f.llm.calls.slice(0, 8).flatMap(({ body }) => contentsOf(body).map(({ n }) => n));
  assert.deepEqual(parts, Array.from({ length: result.read }, (_, index) => index + 1));
  for (const { body } of f.llm.calls) assert.ok(estimatedTokens(body.messages.map(({ content }) => content).join('')) + body.max_tokens <= 4096);
  const last = said(f.llm.calls[8].body);
  assert.equal(last.match(/Relevé de/gu).length, 8);
  assert.doesNotMatch(last, /Sans renvoi|autre partie/u);
  assert.equal(f.logs.at(-1).calls, 9);
  assert.doesNotMatch(JSON.stringify(f.logs), /Idée|Relevé/u);
});

test('une question sur un grand tableau commence par les objets qui en parlent', async t => {
  const objects = [...many(300), note('loin', 'Le budget est de 900 euros', 0, 90_000)];
  const f = await fixture(t, { objects, env: small, answer: body => gathering(body) ? contentsOf(body)[0].texte.includes('budget') ? '- 900 euros [1]' : 'Rien' : 'Le budget est de 900 euros [1].' });
  const { result } = await f.ask(f.editor, 'question', undefined, { prompt: 'Quel est le budget ?' });
  assert.deepEqual(result.passages, [{ kind: 'paragraph', text: 'Le budget est de 900 euros.', sources: ['loin'] }]);
  assert.ok(result.read < result.total);
  f.llm.answer = () => 'Rien';
  const sent = f.llm.calls.length;
  assert.deepEqual((await f.ask(f.editor, 'question', undefined, { prompt: 'Quel est le budget ?' })).result.passages, []);
  assert.equal(f.llm.calls.length - sent, 8);
});

test('les droits se relisent entre deux parties, et chaque partie compte dans les limites', async t => {
  let f;
  let turn = 0;
  f = await fixture(t, { objects: many(300), env: { ...small, CANEVIF_AI_TOTAL_PER_HOUR: '30' }, answer: async body => {
    turn += 1;
    if (turn === 2) await f.ok(f.owner, `${f.at}/private-workshop`, 'POST', { action: 'start', anonymous: true, allowOthersToClose: false });
    return reader(JSON.stringify(report))(body);
  } });
  const stopped = await f.ask(f.editor, 'report');
  assert.equal(stopped.data.type, 'error');
  assert.equal(stopped.data.code, 'ai_private_round');
  assert.equal(f.llm.calls.length, 2);
});

test('un vote effacé pendant la lecture arrête le compte rendu : ses totaux ne partent plus et ne reviennent pas', async t => {
  const f = await fixture(t, { objects: many(300), env: small });
  const id = randomUUID();
  const vote = data => f.ok(f.owner, `${f.at}/voting`, 'POST', { id, ...data });
  await vote({ action: 'start', name: 'Tri confidentiel', votes: 1, closers: 'editors', kinds: ['sticky'], objectIds: null });
  await vote({ action: 'vote', expectedVersion: 0, votes: ['n0000'] });
  await vote({ action: 'close' });
  f.llm.answer = async body => { if (f.llm.calls.length === 2) await vote({ action: 'delete' }); return reader(JSON.stringify(report))(body); };
  const { data } = await f.ask(f.editor, 'report');
  assert.deepEqual([data.type, data.code], ['error', 'ai_vote_removed']);
  assert.doesNotMatch(JSON.stringify(data), /Tri confidentiel/u);
  assert.equal(f.llm.calls.length, 2);
});

test('la limite d’une heure arrête un grand tableau au milieu, sans rien rendre à moitié', async t => {
  const f = await fixture(t, { objects: many(300), env: { ...small, CANEVIF_AI_TOTAL_PER_HOUR: '10' }, answer: reader(JSON.stringify(report)) });
  // Hors d’un espace, la moitié du total : cinq demandes au modèle.
  const { data } = await f.ask(f.editor, 'report');
  assert.deepEqual([data.type, data.code], ['error', 'rate_limited']);
  assert.equal(f.llm.calls.length, 5);
});

test('chaque partie compte pour la personne ; un objet supprimé entre deux parties ne part plus', async t => {
  const f = await fixture(t, { objects: many(300), env: { ...small, CANEVIF_AI_PERSON_PER_HOUR: '5' }, answer: reader(JSON.stringify(report)) });
  const { write } = await f.open(f.owner);
  let turn = 0;
  const read = reader(JSON.stringify(report));
  f.llm.answer = async body => { turn += 1; if (turn === 1) await write({ kind: 'delete', objectId: 'n0040' }); return read(body); };
  const { data } = await f.ask(f.editor, 'report');
  assert.deepEqual([data.type, data.code], ['error', 'rate_limited']);
  assert.equal(f.llm.calls.length, 5);
  const sent = f.llm.calls.flatMap(({ body }) => contentsOf(body).map(({ n }) => n));
  assert.ok(sent.includes(40) && !sent.includes(41) && sent.includes(42));
});

test('deux votes du même nom restent distincts', async t => {
  const f = await fixture(t, { objects: [note('a', 'Un'), note('b', 'Deux', 200)], answer: () => JSON.stringify(report) });
  for (const objectId of ['a', 'b']) {
    const id = randomUUID();
    await f.ok(f.owner, `${f.at}/voting`, 'POST', { action: 'start', id, name: 'Tri', votes: 1, closers: 'editors', kinds: ['sticky'], objectIds: null });
    await f.ok(f.owner, `${f.at}/voting`, 'POST', { action: 'vote', id, expectedVersion: 0, votes: [objectId] });
    await f.ok(f.owner, `${f.at}/voting`, 'POST', { action: 'close', id });
  }
  const { result } = await f.ask(f.editor, 'report');
  assert.deepEqual(result.votes, [{ name: 'Tri', results: [{ id: 'b', count: 1 }] }, { name: 'Tri (2)', results: [{ id: 'a', count: 1 }] }]);
  assert.deepEqual(contentsOf(f.llm.calls[0].body).map(({ voix }) => voix), [{ 'Tri (2)': 1 }, { Tri: 1 }]);
});

test('une longue question sur un très grand tableau se trie sans bloquer le serveur', () => {
  const items = Array.from({ length: 10_000 }, (_, index) => ({ text: `${index} ${'atelier budget équipe '.repeat(36)}` }));
  const question = Array.from({ length: 500 }, (_, index) => `z${index.toString(36).padStart(3, 'q')}`).join(' ');
  const start = performance.now();
  assert.equal(closestFirst(items, question).length, 10_000);
  assert.ok(performance.now() - start < 4000, `${performance.now() - start} ms`);
});

test('ordre de lecture, parties et notes : rien ne se perd ni ne se répète', () => {
  const at = (id, x, y, frameParentId) => ({ id, x, y, w: 10, h: 10, ...(frameParentId && { frameParentId }), type: 'sticky', text: id });
  assert.deepEqual(inReadingOrder([at('c', 0, 500), at('b2', 90, 10, 'z'), at('z', 300, 0), at('a', 0, 5), at('b1', 10, 0, 'z'), at('x', 0, 0, 'y'), at('y', 0, 0, 'x')]).map(({ id }) => id), ['a', 'z', 'b1', 'b2', 'c', 'x', 'y']);
  const items = Array.from({ length: 40 }, (_, index) => ({ id: `i${index}`, type: 'sticky', text: index === 3 ? '界'.repeat(3000) : `texte ${index}` }));
  const { parts, read, shortened } = boardParts(items, 200, 50);
  assert.deepEqual([read, shortened], [40, 1]);
  for (const { lines } of parts) assert.ok(estimatedTokens(lines.join('\n')) <= 200);
  assert.deepEqual(boardParts(items, 5).parts, []);
  assert.deepEqual(gatheredNotes('- un [2]\n- deux [9, 3]\n- trois', items, { from: 1, lines: ['', ''] }, 5), [{ texte: 'un', n: [2] }, { texte: 'deux', n: [3] }]);
  assert.equal(fittedNotes([{ texte: 'x'.repeat(5000), n: [1] }], 20), undefined);
  assert.deepEqual(closestFirst([{ text: 'Le café' }, { text: 'Les budgets' }, { text: 'Rien' }], 'Quel budget pour le CAFE ?').map(({ text }) => text), ['Le café', 'Les budgets', 'Rien']);
});
