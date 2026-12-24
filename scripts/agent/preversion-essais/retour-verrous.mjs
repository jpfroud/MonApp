// Retour à une image qui ignore le verrou étendu et les contenus privés d'une manche, puis remise à niveau.
//   node scripts/agent/preversion-essais/retour-verrous.mjs <ancienne image> <nouvelle image> <dossier des captures> <cas>
// Cas : terminee (l'ancienne version termine la manche) et ouverte (la manche attend le retour de la nouvelle).
// Porte aussi un connecteur façonné, une taille « Auto » et un salon décrit et favori, arrivés après 7fd81eda.
import { randomUUID } from 'node:crypto';
import { serializeTableText } from '../../../server/table-text.mjs';
import { answer, bench, expectSame, note, pixel, sticky } from './banc.mjs';

const [older, newer, out, mode] = process.argv.slice(2);
if (!older || !newer || !out || !['terminee', 'ouverte'].includes(mode)) throw new Error('Usage : retour-verrous.mjs <ancienne> <nouvelle> <dossier> <terminee|ouverte>');
const check = (label, right, seen = '') => { note(label, right ? 'oui' : `NON ${typeof seen === 'string' ? seen : JSON.stringify(seen)?.slice(0, 400)}`); if (!right) process.exitCode = 1; };

const at = (type, x, y, more) => ({ id: randomUUID(), type, x, y, w: 200, h: 120, text: '', ...more });
const freed = at('rect', -620, -340, { text: 'Consigne' }), kept = at('image', -380, -340, { url: pixel }), held = sticky('Note tenue', -140, -340);
const board = at('table', 60, -340, { w: 260, text: serializeTableText([['Quoi', 'Qui'], ['Salle', 'Luc']]) }), relocked = at('ellipse', 360, -340, { text: 'Rond' });
const [from, to] = [at('rect', -620, -100, { text: 'Départ' }), at('rect', -200, 40, { text: 'Arrivée' })];
const route = { from: 0.3, axis: 'x', turns: [[0.4, 12]] };
const shaped = { id: randomUUID(), type: 'connector', text: '', x: -420, y: -40, w: 220, h: 140, fromId: from.id, toId: to.id, lineRoute: 'elbow' };
const locked = [freed, kept, held, board, relocked];
const secret = 'Budget-secret-quartz';
const contents = [
  ['photo', { type: 'image', w: 320, h: 200, url: pixel, imageAlt: secret }],
  ['grille', { type: 'table', w: 300, h: 150, text: serializeTableText([['Poste', 'Montant'], ['Avis', secret]]), fill: '#ffffff', stroke: '#d7d9e9', strokeWidth: 1.8 }],
];

await bench({ first: newer, out, names: ['Camille Martin', 'Noa Petit'], objects: [...locked, from, to, shaped], options: { facilitatorLockBatches: 1, drawingChoices: 1, shapeSizeResets: 1 } }, async bed => {
  const { people: [owner, member], path, serve, call, read, live, update, open } = bed;
  const byId = async ({ id }) => (await read()).objects.find(object => object.id === id);
  // La commande de verrou veut la portée de la liaison en cours.
  const lock = (who, object, mode) => who.page.evaluate(({ path, id, account, mode }) => new Promise((resolve, reject) => {
    const socket = new WebSocket(`${location.origin.replace('http', 'ws')}${path}/live?account=${account}&facilitatorLockBatches=1`);
    socket.onmessage = async ({ data }) => {
      const message = JSON.parse(data);
      if (message.type !== 'snapshot') return;
      const headers = { 'X-MonApp-Account': account, 'X-MonApp-Draft-Scope': message.draftScope, 'Content-Type': 'application/json' };
      try {
        const state = await (await fetch(`${path}/object-lock/${id}`, { headers })).json();
        if (!mode) return resolve(state.mode ?? state.message);
        const placed = await fetch(`${path}/object-lock/${id}`, { method: 'PUT', headers, body: JSON.stringify({ operationId: crypto.randomUUID(), draftScope: message.draftScope, expectedGeneration: state.generation, expectedToken: state.token, mode }) });
        resolve(placed.status);
      } catch (error) { reject(error); } finally { socket.close(); }
    };
  }), { path, id: object.id, account: who.user.id, mode });
  const round = async (who, data) => call(who, data ? 'POST' : 'GET', `${path}/private-workshop`, data);
  const shows = value => JSON.stringify(value).includes(secret);
  // Tout ce qu'une personne reçoit du tableau : liaison en direct, lecture, manche, historique, journal.
  const received = async who => [await live(who), (await call(who, 'GET', path)).body, (await round(who)).body, (await call(who, 'GET', `${path}/history`)).body, (await call(who, 'GET', `${path}/object-history`)).body];

  for (const object of locked) check(`verrou d’animation posé, ${object.type}`, await lock(owner, object, 'facilitator') < 300);
  for (const object of locked) check(`refusé à un membre, ${object.type}`, (await update(member, object, { locked: false })).startsWith('refus'));
  note('tracé façonné', await update(owner, shaped, { handRoute: route }));
  note('taille choisie', await update(owner, from, { fontSize: 32 }));
  note('taille Auto', await update(owner, from, { fontSize: null }));
  check('tracé et taille gardés', (await byId(shaped)).handRoute?.axis === 'x' && (await byId(from)).fontSize === undefined, [await byId(shaped), await byId(from)]);
  const { organization } = (await call(owner, 'POST', '/api/organizations', { name: 'Atelier' })).body;
  const { space: room } = (await call(owner, 'POST', `/api/organizations/${organization.id}/spaces`, { name: 'Design' })).body;
  const rooms = async () => (await call(owner, 'GET', `/api/organizations/${organization.id}/spaces`)).body.spaces.find(({ id }) => id === room.id);
  note('salon décrit', answer(await call(owner, 'PATCH', `/api/spaces/${room.id}`, { name: 'Design', description: 'Maquettes et parcours' })));
  note('salon favori', answer(await call(owner, 'PUT', `/api/spaces/${room.id}/favorite`)));
  check('description et favori gardés', (await rooms()).favorite && (await rooms()).description === 'Maquettes et parcours');

  note('mode privé lancé', answer(await round(owner, { action: 'start', anonymous: false, allowOthersToClose: false })));
  const roundId = (await round(owner)).body.round.id;
  for (const [index, [noteId, object]] of contents.entries()) note(`${object.type} privé`, answer(await round(member, { action: 'save-note', roundId, noteId, text: '', x: -100 + index * 340, y: 120, object })));
  check('contenu relu par son auteur', shows((await call(member, 'GET', `${path}/private-workshop/grille`)).body));
  check('rien chez l’animatrice', !shows(await received(owner)));
  await open(owner, `${mode}-1-nouvelle`);
  await open(member, `${mode}-1-nouvelle-auteur`);
  const before = await read();

  await serve(older);
  expectSame('ancienne : relu à l’identique', await read(), before);
  for (const [who, label] of [[owner, 'animatrice'], [member, 'auteur']]) check(`ancienne : contenu privé absent chez l’${label}`, !shows(await received(who)));
  await open(owner, `${mode}-2-ancienne`);
  await open(member, `${mode}-2-ancienne-auteur`);
  note('ancienne : salon', (({ name, description = 'sans description', favorite = false }) => ({ name, description, favorite }))(await rooms()));
  for (const object of [freed, held, board]) note(`ancienne : un membre lève le verrou, ${object.type}`, await update(member, object, { locked: false }));
  note('ancienne : bout façonné déplacé', await update(owner, to, { x: -160 }));
  for (const locked of [false, true]) note(`ancienne : rond ${locked ? 'verrouillé de nouveau' : 'levé'}`, await update(member, relocked, { locked }));
  if (mode === 'terminee') {
    note('ancienne : manche terminée', answer(await round(owner, { action: 'close', roundId })));
    const published = (await read()).objects.filter(object => !before.objects.some(({ id }) => id === object.id));
    note('ancienne : publié', published.map(({ type, text, w, h }) => ({ type, text, w, h })));
    check('ancienne : aucun contenu privé publié', !shows(published));
    await open(owner, `${mode}-3-ancienne-terminee`);
  }
  const middle = await read();

  await serve(newer);
  expectSame('nouvelle : relu à l’identique', await read(), middle);
  check('nouvelle : tracé façonné revenu', JSON.stringify((await byId(shaped)).handRoute) === JSON.stringify(route), await byId(shaped));
  check('nouvelle : description et favori revenus', (await rooms()).favorite && (await rooms()).description === 'Maquettes et parcours', await rooms());
  if (mode === 'ouverte') {
    note('nouvelle : verrou lu pendant la manche', await lock(owner, kept));
    check('nouvelle : contenu rendu à son auteur', shows((await call(member, 'GET', `${path}/private-workshop/grille`)).body));
    check('nouvelle : toujours rien chez l’animatrice', !shows(await received(owner)));
    note('nouvelle : manche terminée', answer(await round(owner, { action: 'close', roundId })));
    const types = (await read()).objects.filter(object => !before.objects.some(({ id }) => id === object.id)).map(({ type }) => type).sort();
    check('nouvelle : image et tableau révélés', types.join() === 'image,table', types);
  } else check('nouvelle : aucun reste du contenu', !shows([await received(owner), await received(member)]));
  // Une manche ouverte suspend les commandes de verrou : on les lit une fois qu'elle est finie.
  for (const object of locked) note(`nouvelle : niveau du verrou, ${object.type}`, await lock(owner, object));
  check('nouvelle : l’image intacte retrouve son niveau', await lock(owner, kept) === 'facilitator');
  check('nouvelle : refusée à un membre', (await update(member, kept, { locked: false })).startsWith('refus'));
  await open(owner, `${mode}-4-remise`);
});
