// Retour à l'ancienne version avec les contenus arrivés après 21e63d8, puis remise à niveau.
//   eval "$(scripts/agent/tls-certs.sh)"
//   node scripts/agent/preversion-essais/retour-contenus.mjs <ancienne image> <nouvelle image> <dossier des captures>
// Tableau réglé, grille mêlée, zone neuve, carte de lien, étape masquée, commentaire libre, accès général, visiteurs, version.
import { randomUUID } from 'node:crypto';
import { answer, bench, expectSame, note, sticky } from './banc.mjs';

const [older, newer, out] = process.argv.slice(2);
if (!older || !newer || !out) throw new Error('Usage : retour-contenus.mjs <ancienne image> <nouvelle image> <dossier>');

// Largeurs et hauteurs, puis encre et gras d'une cellule : adresses de src/table-size.ts et src/table-cell-format.ts.
const sized = [{ x: 9000 * 256 + 1, y: 120 }, { x: 9001 * 256 + 1, y: 330 }, { x: 9100 * 256 + 1, y: 60 }, { x: 9101 * 256 + 1, y: 180 },
  { x: 10_000 * 256 + 255, y: 0xc62828 }, { x: 20_000 * 256 + 1, y: 1024 }];
const table = { id: randomUUID(), type: 'table', text: 'Un\tDeux\nTrois\tQuatre', x: -640, y: 260, w: 450, h: 240, points: sized };
const zone = { id: randomUUID(), type: 'frame', text: 'Zone neuve', x: 120, y: -420, w: 420, h: 300, shape: 'rectangle', fill: '#ffffff', fontSize: 36, fontWeight: 'bold' };
const secret = sticky('Montant réservé', 200, -320, { frameParentId: zone.id });
const card = { id: randomUUID(), type: 'rect', shape: 'rounded-rectangle', text: 'Guide\nexample.test', linkUrl: 'https://example.test/guide', x: 200, y: 260, w: 280, h: 96, fill: '#ffffff' };
const cells = [0, 1, 2, 3].map(index => sticky(`G${index + 1}`, -640 + index * 180, -300));
const inside = { id: randomUUID(), type: 'text', text: 'Texte rangé', x: -600, y: 700, w: 120, h: 40 };
const env = { MONAPP_VISITOR_LINKS: '1', MONAPP_VISITOR_CONTRIBUTION: '1' };

await bench({ first: newer, out, names: ['Camille Martin', 'Noa Petit', 'Lou Girard'], objects: [table, zone, secret, card, ...cells, inside], env, secure: true, options: { richCopy: 1, gridAreaCopy: 1 } }, async bed => {
  const { people: [owner, member, stranger], path, serve, call, read, find, update, create, erase, open } = bed;
  const formats = { 'X-MonApp-Outline-Paragraphs': '1', 'X-MonApp-Outline-Frames': '1', 'X-MonApp-Outline-Nesting': '1', 'X-MonApp-Outline-Objects': '1' };
  const outline = async (method = 'GET', suffix = '', data) => {
    const response = await owner.page.request.fetch(`${path}/presentation-outline${suffix}`, { method, headers: { ...formats, 'X-MonApp-Account': owner.user.id, Origin: new URL(owner.page.url()).origin }, ...(data && { data }) });
    return { status: response.status(), body: await response.json().catch(() => null) };
  };
  const steps = async () => (await outline()).body?.outline;
  const pin = async object => {
    const [{ version }, { revision, draftScope }] = [await steps(), await read()];
    return outline('PATCH', '', { action: 'add', kind: object.type, objectId: object.id, observedRevision: revision, expectedVersion: version, draftScope });
  };
  const cover = async (action, object) => {
    const { generation } = (await steps()).steps.find(({ id }) => id === object.id);
    return outline('PATCH', '/covers', { action, objectId: object.id, generation, draftScope: (await read()).draftScope });
  };
  // Un visiteur en lecture : la page entière, dans un navigateur sans compte.
  const visit = async (token, name) => {
    const context = await owner.page.context().browser().newContext({ viewport: { width: 1440, height: 900 }, locale: 'fr-FR', baseURL: new URL(owner.page.url()).origin, serviceWorkers: 'block', ignoreHTTPSErrors: true });
    const page = await context.newPage();
    let body = '';
    page.on('response', async response => { if (response.url().endsWith('/api/visitors/board')) body = await response.text().catch(() => body); });
    try {
      await page.goto(`/visiteur#visiteur=${token}`);
      const enter = page.getByRole('button', { name: /Entrer en visiteur|Ouvrir pour contribuer|Ouvrir le tableau|Ouvrir en lecture/u }).first();
      await enter.click({ timeout: 8000 }).catch(() => {});
      await page.waitForTimeout(2500);
      await page.screenshot({ path: `${out}/${name}.png` });
      return body ? (body.includes('Montant réservé') ? 'reçoit « Montant réservé »' : 'ne reçoit pas « Montant réservé »') : `rien reçu : ${(await page.locator('body').innerText()).slice(0, 160)}`;
    } finally { await context.close(); }
  };
  const moveGrid = async (who, dx) => {
    const scene = await read();
    const grid = scene.objects.find(object => object.gridArea);
    const ids = grid.gridArea.noteIds ?? grid.gridArea.order ?? scene.objects.filter(object => object.frameParentId === grid.id && object.type === 'sticky').map(({ id }) => id);
    return answer(await call(who, 'POST', `${path}/grid-areas`, { id: randomUUID(), draftScope: scene.draftScope, observedRevision: scene.revision,
      areas: [{ id: grid.id, expected: { x: grid.x, y: grid.y, w: grid.w, h: grid.h, text: grid.text, noteIds: ids }, next: { x: grid.x + dx, y: grid.y, w: grid.w, text: grid.text, noteIds: ids } }],
      notes: ids.map(id => scene.objects.find(object => object.id === id)).map(({ id, x, y, w, h, frameParentId }) => ({ id, expected: { x, y, w, h, parentId: frameParentId ?? null } })) }));
  };

  // À la souris, comme une personne : la grille se prend par sa bande de titre.
  const dragGrid = async name => {
    await open(owner, name);
    const at = async () => (await read()).objects.find(object => object.gridArea);
    const { x, y, w } = await at();
    const box = await owner.page.getByTestId('board-canvas').boundingBox();
    const [left, top] = [box.x + box.width / 2 + x + w - 30, box.y + box.height / 2 + y + 14];
    await owner.page.mouse.move(left, top);
    await owner.page.mouse.down();
    await owner.page.mouse.move(left + 15, top + 10, { steps: 4 });
    await owner.page.mouse.move(left + 40, top + 30, { steps: 8 });
    await owner.page.waitForTimeout(300);
    await owner.page.mouse.up();
    await owner.page.waitForTimeout(1200);
    await owner.page.screenshot({ path: `${out}/${name}-apres.png` });
    const after = await at();
    return after.x === x && after.y === y ? 'reste en place' : `déplacée de ${Math.round(after.x - x)}, ${Math.round(after.y - y)}`;
  };

  // 1. La nouvelle version écrit.
  const scene = await read();
  note('grille', (await call(owner, 'POST', `${path}/grid-areas`, { id: randomUUID(), draftScope: scene.draftScope, observedRevision: scene.revision,
    areas: [{ id: randomUUID(), expected: null, next: { x: -660, y: -340, w: 560, text: 'Grille mêlée', noteIds: cells.map(({ id }) => id) } }],
    notes: cells.map(({ id }) => scene.objects.find(object => object.id === id)).map(({ id, x, y, w, h }) => ({ id, expected: { x, y, w, h, parentId: null } })) })).status);
  const grid = (await read()).objects.find(object => object.gridArea);
  note('texte rangé dans la grille', await update(owner, inside, { x: grid.x + 40, y: grid.y + grid.h - 10, frameParentId: grid.id }, { expectedFrameLayout: { x: inside.x, y: inside.y, parentId: null } }));
  note('nouvelle : grille mêlée, déplacer', await moveGrid(owner, 10));
  note('nouvelle : grille mêlée, à la souris', await dragGrid('contenus-1-grille'));
  note('étape ajoutée', (await pin(zone)).status);
  note('étape masquée', (await cover('hide', zone)).status);
  note('commentaire libre', answer(await call(owner, 'POST', `${path}/comments`, { text: 'Commentaire libre', position: { x: 40, y: 40 } })));
  const reading = await call(owner, 'POST', `${path}/visitor-link`, { durationHours: 24, role: 'read' });
  note('lien visiteur en lecture', reading.status);
  note('nouvelle : visiteur', await visit(reading.body.token, 'contenus-1-visiteur'));
  const saved = await call(owner, 'POST', `${path}/versions`, { name: 'Avant le retour' });
  note('version', saved.status);
  // Accès général d'un tableau d'espace.
  const { organization } = (await call(owner, 'POST', '/api/organizations', { name: 'Studio Nord' })).body;
  const { space } = (await call(owner, 'POST', `/api/organizations/${organization.id}/spaces`, { name: 'Projets' })).body;
  for (const person of [member, stranger]) {
    const { token } = (await call(owner, 'POST', `/api/organizations/${organization.id}/invites`)).body;
    await call(person, 'POST', '/api/organization-invites/redeem', { token });
  }
  const shared = (await call(owner, 'POST', '/api/boards', { name: 'Tableau du salon', spaceId: space.id })).body.board;
  const enter = person => call(person, 'POST', `/api/boards/${shared.id}/general-access`, {});
  const seen = async person => (await call(person, 'GET', `/api/boards/${shared.id}`)).status;
  note('accès ouvert aux membres', (await call(owner, 'PUT', `/api/boards/${shared.id}/general-access`, { audience: 'members', role: 'editor' })).status);
  note('Noa entre par le lien', answer(await enter(member)));
  await open(owner, 'contenus-1-nouvelle');
  const before = await read();

  // 2. L'ancienne version lit et modifie.
  await serve(older);
  const old = await read();
  expectSame('ancienne : relu à l’identique', old, before);
  await open(owner, 'contenus-2-ancienne');
  await open(member, 'contenus-2-ancienne-membre');
  note('ancienne : visiteur en lecture', await visit(reading.body.token, 'contenus-2-visiteur'));
  note('ancienne : étapes du plan', (await steps())?.steps?.map(step => [step.text ?? step.title, step.hidden ?? 'visible']));
  note('ancienne : commentaires', old.comments?.map(({ text }) => text));
  note('ancienne : tableau, déplacer', await update(owner, table, { x: -620 }));
  note('ancienne : zone neuve, renommer', await update(owner, zone, { text: 'Zone renommée' }));
  note('ancienne : zone neuve, agrandir', await update(owner, zone, { w: 460 }));
  note('ancienne : carte, déplacer', await update(owner, card, { x: 240 }));
  note('ancienne : grille mêlée, déplacer', await moveGrid(owner, 10));
  note('ancienne : grille mêlée, à la souris', await dragGrid('contenus-2-grille'));
  note('ancienne : texte de la grille, écrire', await update(owner, inside, { text: 'Texte récrit' }));
  note('ancienne : post-it de la grille, supprimer', await erase(owner, cells[3]));
  note('ancienne : tableau dupliqué', answer(await call(owner, 'POST', `${path}/duplicate`, {})));
  const copy = await call(owner, 'POST', `${path}/versions/${saved.body.version.id}`, {});
  note('ancienne : version rouverte', copy.status === 201 ? (await call(owner, 'GET', `/api/boards/${copy.body.board.id}`)).body.objects.length : answer(copy));
  note('ancienne : objets du tableau', (await read()).objects.length);
  note('ancienne : Noa déjà entrée', await seen(member));
  note('ancienne : Lou, par le lien', [answer(await enter(stranger)), await seen(stranger)]);
  note('ancienne : nouveau post-it', await create(member, { text: 'Écrit sous l’ancienne' }));
  const middle = await read();
  // La précaution du guide : sans les liens visiteurs, le contenu masqué n'est plus servi.
  await serve(older, { MONAPP_VISITOR_LINKS: '0', MONAPP_VISITOR_CONTRIBUTION: '0' });
  note('ancienne, liens fermés : visiteur en lecture', await visit(reading.body.token, 'contenus-2-ferme'));

  // 3. La nouvelle version revient.
  await serve(newer);
  expectSame('nouvelle : relu à l’identique', await read(), middle);
  note('nouvelle : tailles et mise en forme gardées', JSON.stringify((await find(table.text))?.points) === JSON.stringify(sized));
  note('nouvelle : étape encore masquée', (await steps()).steps);
  note('nouvelle : visiteur en lecture', await visit(reading.body.token, 'contenus-3-visiteur'));
  note('nouvelle : grille mêlée, à la souris', await dragGrid('contenus-3-grille'));
  note('nouvelle : Lou, par le lien', [answer(await enter(stranger)), await seen(stranger)]);
  await open(owner, 'contenus-3-nouvelle');
});
