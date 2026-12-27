/** Chaque message d’une page ouverte, envoyé par chaque rôle : `liveMessages` (tests/support/access-table.mjs) dit qui est servi. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { liveMessages } from '../support/access-table.mjs';
import { boardWithRoles } from '../support/board-roles.mjs';
import { breakoutTypes } from '../../server/breakout-frames.mjs';
import { sharedPresentationTypes } from '../../server/shared-presentation.mjs';

// Les appels s’activent par réglage : éteints, leurs messages ne prouveraient rien.
process.env.CANEVIF_BOARD_CALLS = '1';
const ladder = ['viewer', 'commenter', 'editor', 'facilitator', 'owner'];
const barred = new Set(['forbidden', 'write_scope_changed', 'breakout_forbidden', 'breakout_editor_required', 'breakout_owner_required', 'call_host_required']);
const features = ['workshopTools', 'workshopShapeTools', 'participantTools', 'followControls', 'tableIndependentCopies', 'tableIndependentCopyBatches', 'richText', 'richTextShapeLabels', 'richTextLists', 'richTextLinks', 'richTextCells', 'richTextCellLists', 'richTextCellLinks'];

test('chaque message sert le moindre rôle admis, et refuse ceux d’en dessous', { timeout: 120_000 }, async t => {
  const f = await boardWithRoles(t);
  await f.designate(f.facilitator);
  const witness = await f.open(f.owner, features);
  let heard = '';
  witness.socket.on('message', raw => { heard += raw; });
  const faults = [];
  const ids = { missing: randomUUID() };
  for (const [index, who] of ladder.slice(0, -1).entries()) {
    const live = await f.open(f[who], features);
    const scope = live.scope ?? f.scopeOf(f[who]) ?? witness.scope;
    for (const [type, { least, body = {}, silent }] of Object.entries(liveMessages)) {
      const admitted = least === who;
      if (!admitted && ladder.indexOf(least) <= index) continue;
      const answers = [], collect = raw => answers.push(JSON.parse(raw));
      live.socket.on('message', collect);
      // Les messages se traitent dans l’ordre : la réponse au dernier dit que le premier est fini.
      const last = live.fresh(message => message.type === 'error' && message.message === 'Message inconnu.');
      live.send({ type: type.split(' ')[0], ...typeof body === 'function' ? body({ scope, ids, text: admitted ? 'ADMIS' : 'INTERDIT' }) : body });
      live.send({ type: 'fin' });
      await last;
      live.socket.off('message', collect);
      await new Promise(resolve => setTimeout(resolve, 20)); // Sous 120 messages par seconde.
      const refusal = answers.find(message => message.code && message.message !== 'Message inconnu.' || message.type === 'shared-presentation-comment-result');
      if (admitted) {
        if (barred.has(refusal?.code)) faults.push(`${who}, pourtant admis · ${type} : ${refusal.code}`);
        continue;
      }
      if (silent ? refusal : !barred.has(refusal?.code) && !(type === 'shared-presentation-comment-post' && refusal?.accepted === false)) faults.push(`${who} · ${type} : ${refusal?.code ?? 'aucun refus'}`);
    }
    await live.close();
  }
  assert.deepEqual(faults, []);
  assert.ok(!heard.includes('INTERDIT'));
  const written = await f.objects();
  assert.ok(written.length, 'un éditeur admis écrit');
  assert.ok(written.every(({ text }) => text === 'ADMIS'), 'un rôle refusé a écrit');
});

test('chaque message lu par le serveur est rangé dans la table', () => {
  const folder = new URL('../../server/', import.meta.url);
  const read = name => readFileSync(new URL(name, folder), 'utf8');
  const live = read('live.mjs');
  const found = new Set([...breakoutTypes, ...sharedPresentationTypes]);
  for (const [, type] of live.matchAll(/input\.type [!=]== '([a-z-]+)'/gu)) found.add(type);
  for (const [, type] of live.matchAll(/\['(op-[a-z-]+)', '(?:create|delete)'\]/gu)) found.add(type);
  for (const [, type] of live.matchAll(/const callTypes = new Set\(\[([^\]]+)\]/gu)) for (const [, name] of type.matchAll(/'([a-z-]+)'/gu)) found.add(name);
  // Les noms gardés dans une constante : seuls ceux que `live.mjs` connaît arrivent d’une page de membre.
  for (const file of readdirSync(folder).filter(name => name.endsWith('.mjs'))) {
    for (const [, constant, type] of read(file).matchAll(/const (\w+BatchType) = '([a-z-]+)'/gu)) if (new RegExp(`\\b${constant}\\b`, 'u').test(live)) found.add(type);
  }
  for (const [, type] of read('visitor-comment-live.mjs').matchAll(/input\?\.type === '([a-z-]+)'/gu)) found.add(type);
  assert.ok(found.size > 60, String(found.size));
  assert.deepEqual([...found].filter(type => !Object.hasOwn(liveMessages, type)), []);
  assert.deepEqual(Object.keys(liveMessages).filter(type => !found.has(type.split(' ')[0])), [], 'un message qui n’existe plus');
});
