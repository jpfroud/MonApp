// Retour à 63cd2828 avec les contenus arrivés après elle, puis remise à niveau.
//   eval "$(scripts/agent/tls-certs.sh)"
//   node scripts/agent/preversion-essais/retour-lots.mjs <ancienne image> <nouvelle image> <dossier des captures>
// Grand tableau, tableau dynamique en Colonnes, liaison vers une cellule, surlignage, modèle publié, lien visiteur de trente jours, et les contrats facultatifs de l'administration installés.
import { randomUUID } from 'node:crypto';
import { registerHooks } from 'node:module';
import { serializeTableText } from '../../../server/table-text.mjs';
import { answer, bench, expectSame, note, sticky } from './banc.mjs';

const hook = registerHooks({ resolve(specifier, context, next) {
  try { return next(specifier, context); } catch (error) { if (!specifier.startsWith('.')) throw error; return next(`${specifier}.ts`, context); }
} });
const { writeTableStyle } = await import('../../../src/table-style.ts');
const { parseTableText } = await import('../../../src/table.ts');
const { addLanes, newDynamicTable, renameTable, startDynamicTable } = await import('../../../src/dynamic-table/dynamic-table.ts');
hook.deregister();

const [older, newer, out] = process.argv.slice(2);
if (!older || !newer || !out) throw new Error('Usage : retour-lots.mjs <ancienne image> <nouvelle image> <dossier>');
const check = (label, right, seen = '') => { note(label, right ? 'oui' : `NON ${typeof seen === 'string' ? seen : JSON.stringify(seen)}`); if (!right) process.exitCode = 1; };

const apply = (table, change) => {
  if (typeof change !== 'object') throw new Error(change);
  return { ...table, ...(change.rows && { text: serializeTableText(change.rows) }), ...(change.style && { points: writeTableStyle(change.style) }) };
};
const large = { id: randomUUID(), type: 'table', x: -640, y: -380, w: 620, h: 400, text: serializeTableText(Array.from({ length: 100 }, (_, row) => Array.from({ length: 5 }, (_, column) => `L${row + 1} C${column + 1}`))) };
let dynamic = { id: randomUUID(), type: 'table', x: 40, y: -380, w: 600, h: 300, ...newDynamicTable() };
dynamic = apply(dynamic, startDynamicTable(dynamic, parseTableText(dynamic.text), 'tasks'));
dynamic = apply(dynamic, renameTable(dynamic, 'Suivi du projet'));
dynamic = { ...dynamic, text: serializeTableText([parseTableText(dynamic.text)[0], ['Réserver la salle', 'À faire', 'Luc', ''], ['Envoyer les invitations', 'Fait', 'Zoé', '']]) };
const lanes = { ...apply(dynamic, addLanes(dynamic, parseTableText(dynamic.text))), id: randomUUID(), y: 0 };
const source = sticky('Vers la cellule', -640, 80);
const none = { x: 0, y: 0 };
const cellLink = { id: randomUUID(), type: 'connector', text: '', x: -490, y: 80, w: 530, h: 100, fromId: source.id, toId: dynamic.id, lineAnchors: 'outline', points: [none, { x: 530, y: -300 }, none, none, none, { x: 1, y: 2 }] };
const marked = sticky('Texte surligné', -440, 80), rewritten = sticky('Autre texte surligné', -240, 80);
const yellow = '#ffe45c';
const highlight = text => ({ version: 1, label: { basis: text, runs: [{ start: 0, end: 5, highlight: yellow }] } });
const contracts = ['node', 'scripts/migrate-workspace-administration.mjs', '--db', '/var/lib/monapp/monapp.sqlite', '--backup', '/var/lib/monapp/avant-administration.sqlite', '--legacy-drained', '--rollback-ready'];

await bench({ first: newer, out, secure: true, env: { MONAPP_VISITOR_LINKS: '1', MONAPP_VISITOR_CONTRIBUTION: '1' }, names: ['Camille Martin', 'Noa Petit'], objects: [large, dynamic, lanes, source, cellLink, marked, rewritten],
  options: { tableViews: 1, dynamicTables: 1, largeTables: 1, richText: 1, richTextLists: 1, richTextLinks: 1, richTextShapeLabels: 1, richCopy: 1, richTextHighlights: 1 } }, async bed => {
  const { people: [owner, member], path, serve, maintain, call, read, live, update, create, erase, open } = bed;
  const byId = async ({ id }) => (await read()).objects.find(object => object.id === id);
  const same = async object => { const now = await byId(object); return now?.text === object.text && JSON.stringify(now?.points) === JSON.stringify(object.points); };
  const formats = async () => new Map(((await live(owner)).textFormats ?? []).map(entry => [entry.objectId, entry.format]));
  const highlighted = async object => JSON.stringify((await formats()).get(object.id) ?? null).includes(yellow);
  const write = async (object, seen, textFormat, more = {}) => live(owner, { id: randomUUID(), kind: 'update', objectId: object.id, observedRevision: (await read()).revision,
    expectedText: object.text, expectedTextFormat: seen, patch: {}, textFormat, ...more }, 'op-rich-text');
  const templates = async () => { const { status, body } = await call(owner, 'GET', '/api/templates'); return status === 200 ? body.templates.filter(({ scope }) => scope !== 'canevif').map(({ name }) => name) : answer({ status, body }); };

  const link = async () => (await call(owner, 'GET', `${path}/visitor-link`)).body;
  const visit = async token => {
    const context = await owner.page.context().browser().newContext({ locale: 'fr-FR', baseURL: new URL(owner.page.url()).origin, ignoreHTTPSErrors: true });
    try {
      const page = await context.newPage();
      let seen = 'aucune réponse';
      page.on('response', response => { if (response.url().endsWith('/api/visitors/board')) seen = response.status(); });
      await page.goto(`/visiteur#visiteur=${token}`);
      await page.getByRole('button', { name: /Entrer en visiteur|Ouvrir pour contribuer|Ouvrir le tableau|Ouvrir en lecture/u }).first().click({ timeout: 8000 }).catch(() => {});
      await page.waitForTimeout(2500);
      return seen;
    } finally { await context.close(); }
  };

  // 1. La nouvelle version écrit, et l'exploitant installe les contrats facultatifs.
  note('contrats facultatifs', await maintain(newer, ...contracts));
  await serve(newer);
  const { organization } = (await call(owner, 'POST', '/api/organizations', { name: 'Atelier' })).body;
  const space = `/api/organizations/${organization.id}`;
  note('espace ouvert à tous', answer(await call(owner, 'GET', `${space}/openings`)));
  const { token } = (await call(owner, 'POST', `${space}/invites`, {})).body;
  note('membre invité', answer(await call(member, 'POST', '/api/organization-invites/redeem', { token })));
  note('avis coupé', answer(await call(member, 'PUT', '/api/notifications/preferences', { kind: 'mention', enabled: false })));
  for (const object of [marked, rewritten]) note('surligner', await write(object, null, highlight(object.text)));
  check('surlignage gardé', await highlighted(marked));
  const published = await call(owner, 'POST', '/api/templates', { requestId: randomUUID(), boardId: path.split('/').at(-1), organizationId: null, name: 'Modèle d’essai', description: 'Pour essayer', category: 'planning' });
  note('modèle publié', answer(published));
  check('modèle listé', (await templates()).includes('Modèle d’essai'), await templates());
  const visitors = await call(owner, 'POST', `${path}/visitor-link`, { durationHours: 24 * 30, role: 'read' });
  note('lien visiteur de trente jours', answer(visitors));
  check('visiteur : tableau reçu', await visit(visitors.body.token) === 200);
  const version = await call(owner, 'POST', `${path}/versions`, { name: 'Avant le retour' });
  note('version', answer(version));
  await open(owner, 'lots-1-nouvelle');
  const before = await read();
  const boards = async () => ((await call(owner, 'GET', '/api/boards')).body.boards ?? []).map(({ name }) => name).sort();
  const names = await boards();

  // 2. L'ancienne version lit et modifie.
  await serve(older);
  expectSame('ancienne : relu à l’identique', await read(), before);
  check('ancienne : mêmes tableaux dans la liste, sans le modèle', (await boards()).join() === names.join(), await boards());
  note('ancienne : modèles', await templates());
  note('ancienne : membres de l’espace', answer(await call(owner, 'GET', `${space}/members`)));
  note('ancienne : espaces à rejoindre', answer(await call(owner, 'GET', `${space}/openings`)));
  check('ancienne : aucun surlignage envoyé', !await highlighted(marked));
  note('ancienne : lien de trente jours', await link());
  check('ancienne : visiteur, tableau reçu', await visit(visitors.body.token) === 200);
  await open(owner, 'lots-2-ancienne');
  await open(member, 'lots-2-ancienne-membre').catch(error => note('membre', error.message.split('\n')[0]));
  for (const [label, object] of [['grand tableau', large], ['tableau dynamique', dynamic], ['vue Colonnes', lanes], ['liaison vers une cellule', cellLink], ['post-it surligné', marked]]) {
    note(`ancienne : ${label}, déplacer`, await update(owner, object, { y: object.y + 12 }));
    note(`ancienne : ${label}, copier`, await create(owner, { ...object, id: randomUUID(), x: object.x + 1400 }));
  }
  note('ancienne : grand tableau, écrire dedans', await update(owner, large, { text: serializeTableText([['Écrasé']]) }, { expectedText: large.text }));
  const cell = dynamic.text.replace('Luc', 'Ana');
  note('ancienne : cellule du tableau dynamique réécrite', await update(owner, dynamic, { text: cell }, { expectedText: dynamic.text }));
  note('ancienne : texte surligné réécrit', await write(rewritten, null, null, { patch: { text: 'Tout autre' } }));
  check('ancienne : grand tableau intact', await same(large));
  note('ancienne : tableau dupliqué', answer(await call(owner, 'POST', `${path}/duplicate`, {})));
  const copy = await call(owner, 'POST', `${path}/versions/${version.body.version.id}`, {});
  note('ancienne : version rouverte', copy.status === 201 ? (await call(owner, 'GET', `/api/boards/${copy.body.board.id}`)).body.objects.length : answer(copy));
  note('ancienne : vue Colonnes, supprimer', await erase(owner, lanes));
  const middle = await read();

  // 3. La nouvelle version revient.
  await serve(newer);
  expectSame('nouvelle : relu à l’identique', await read(), middle);
  check('nouvelle : grand tableau intact', await same(large));
  check('nouvelle : tableau dynamique, nom et types gardés', await same({ ...dynamic, text: cell }), await byId(dynamic));
  check('nouvelle : liaison sur sa cellule', await same(cellLink), await byId(cellLink));
  check('nouvelle : surlignage retrouvé', await highlighted(marked));
  check('nouvelle : pas de surlignage sur le texte réécrit', !await highlighted(rewritten));
  const { history = [] } = (await call(owner, 'GET', `${path}/history?kind=deleted`)).body;
  const entry = history.find(item => item.objectId === lanes.id);
  note('nouvelle : vue Colonnes, récupérer', entry ? answer(await call(owner, 'POST', `${path}/history/${entry.revision}`, { operationId: randomUUID(), draftScope: (await read()).draftScope })) : 'absente des suppressions récupérables');
  check('nouvelle : vue Colonnes retrouvée', await same(lanes), await byId(lanes) ?? null);
  check('nouvelle : modèle retrouvé', (await templates()).includes('Modèle d’essai'), await templates());
  const opened = await call(owner, 'POST', `/api/templates/${published.body.template?.id}/boards`, { name: 'Depuis le modèle' });
  check('nouvelle : tableau tiré du modèle', opened.status === 201 && (await call(owner, 'GET', `/api/boards/${opened.body.board?.id}`)).body.objects?.length === before.objects.length, answer(opened));
  check('nouvelle : avis toujours coupé', (await call(member, 'GET', '/api/notifications/preferences')).body.choices?.mention === false);
  note('nouvelle : version, surlignages', JSON.stringify((await call(owner, 'GET', `${path}/versions/${version.body.version.id}`)).body).length > 0 ? 'lue' : 'vide');
  note('nouvelle : lien de trente jours', await link());
  check('nouvelle : visiteur, tableau reçu', await visit(visitors.body.token) === 200);
  await open(owner, 'lots-3-nouvelle');

  // 4. Même base en mode roulant : l'ancienne image doit refuser de démarrer plutôt que d'abîmer les contrats qu'elle ignore.
  const refused = await serve(older, { MONAPP_ROLLING: '1' }).then(() => 'démarrée', error => error.message);
  check('ancienne en mode roulant : refuse de démarrer', refused.startsWith('Serveur muet'), refused);
  note('raison', refused.split('\n').slice(0, 4).join(' '));
});
