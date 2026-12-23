// Retour à l'ancienne version avec un vote ou un mode privé, puis remise à niveau.
//   node scripts/agent/preversion-essais/retour-atelier.mjs <ancienne image> <nouvelle image> <dossier des captures> <cas>
// Cas : vote (reste ouvert), vote-clos et prive (terminés sous l'ancienne version), termine (tout est terminé avant le retour).
// « prive » et « termine » portent aussi un texte, une forme et un dessin privés, arrivés après e45dd7c.
import { randomUUID } from 'node:crypto';
import { bench, expectSame, note, pixel, sticky } from './banc.mjs';

const [older, newer, out, mode] = process.argv.slice(2);
const voting = mode !== 'prive', secret = ['prive', 'termine'].includes(mode);
if (!older || !newer || !out || !(secret || mode?.startsWith('vote'))) throw new Error('Usage : retour-atelier.mjs <ancienne> <nouvelle> <dossier> <vote|vote-clos|prive|termine>');

const area = { id: randomUUID(), type: 'frame', text: 'Zone libre', x: -600, y: -300, w: 420, h: 320 };
const turned = sticky('Post-it tourné', -540, -200, { rotation: 20, rotationActive: true, frameParentId: area.id });
const [first, second] = [sticky('Un', -110, -230), sticky('Deux', 70, -230)];
const objects = [area, turned, first, second, { id: randomUUID(), type: 'image', text: 'Légende', url: pixel, x: -400, y: 80, w: 180, h: 120 }];
// Les réponses du mode privé portent des caractères invisibles : les montrer.
const brief = value => JSON.stringify(value ?? null).replace(/[\u{e0000}-\u{e007f}]/gu, '¤').slice(0, 500);

await bench({ first: newer, out, names: ['Camille Martin', 'Noa Petit'], objects }, async ({ people: [owner, member], path, serve, call, read, update, open }) => {
  const get = async (who, suffix) => (await call(who, 'GET', path + suffix)).body;
  const post = (who, suffix, data) => call(who, 'POST', path + suffix, data);
  const vote = randomUUID();
  let roundId;
  if (voting) {
    note('vote ouvert', (await post(owner, '/voting', { action: 'start', id: vote, name: 'Que garder ?', votes: 2, closers: 'owner', kinds: ['sticky'], objectIds: null })).status);
    for (const [who, votes] of [[owner, [first.id]], [member, [first.id, second.id]]]) {
      note('bulletin', (await post(who, '/voting', { action: 'vote', id: vote, expectedVersion: 0, votes })).status);
    }
    if (mode === 'termine') note('vote terminé', (await post(owner, '/voting', { action: 'close', id: vote })).status);
  }
  if (secret) {
    note('mode privé lancé', (await post(owner, '/private-workshop', { action: 'start', anonymous: true, allowOthersToClose: false })).status);
    roundId = (await get(owner, '/private-workshop')).round.id;
    note('note privée', (await post(member, '/private-workshop', { action: 'save-note', roundId, noteId: randomUUID(), text: 'Idée privée de Noa', x: 120, y: 80,
      style: { w: 150, h: 90, color: '#ffd1dc', round: false } })).status);
    for (const [index, [text, object]] of [['Titre privé', { type: 'text', w: 220, h: 60, fontSize: 32 }], ['Forme privée', { type: 'ellipse', w: 160, h: 120, fill: '#bfe3f2' }],
      ['', { type: 'pen', w: 100, h: 50, strokeWidth: 6, color: '#c62828', points: [{ x: 0, y: 0 }, { x: 50, y: 50 }, { x: 100, y: 0 }] }]].entries()) {
      note(`${object.type} privé`, (await post(member, '/private-workshop', { action: 'save-note', roundId, noteId: randomUUID(), text, x: 320 + index * 40, y: -300 + index * 140, object })).status);
    }
    if (mode === 'termine') note('mode privé terminé', (await post(owner, '/private-workshop', { action: 'close', roundId })).status);
  }
  await open(owner, `${mode}-1-nouvelle`);
  const before = await read();

  await serve(older);
  expectSame('ancienne : relu à l’identique', await read(), before);
  note('ancienne : activités', brief(await get(owner, '/activities')));
  note('ancienne : mode privé', brief(await get(member, '/private-workshop')));
  await open(owner, `${mode}-2-ancienne`);
  await open(member, `${mode}-2-ancienne-membre`);
  note('ancienne : récrire un post-it', await update(owner, second, { text: 'Deux, récrit' }));
  for (const patch of [{ x: -520, y: -190 }, { w: 170, h: 170 }, { rotation: 35, rotationActive: true }, { text: 'Tourné, récrit' }, { color: '#ffd1dc' }]) {
    note(`ancienne : post-it tourné rangé dans une zone, ${Object.keys(patch)}`, await update(owner, turned, patch));
  }
  if (mode === 'prive') {
    note('ancienne : mode privé terminé', (await post(owner, '/private-workshop', { action: 'close', roundId })).status);
    note('ancienne : notes publiées', brief((await read()).objects.filter(object => !objects.some(({ id }) => id === object.id)).map(({ type, text, w, h, color }) => ({ type, text, w, h, color }))));
  }
  if (mode === 'vote-clos') note('ancienne : vote terminé', (await post(owner, '/activities', { action: 'close', id: vote })).status);
  const middle = await read();

  await serve(newer);
  expectSame('nouvelle : relu à l’identique', await read(), middle);
  note('nouvelle : vote', brief(await get(owner, '/voting')));
  note('nouvelle : résultats des votes', brief(await get(owner, '/voting/history')));
  note('nouvelle : mode privé', brief(await get(owner, '/private-workshop')));
  await open(owner, `${mode}-3-nouvelle`);
});
