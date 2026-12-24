// Consignes d'étape mises en forme : retour à une image qui les ignore, sans toucher au plan puis en y ajoutant une étape.
//   node scripts/agent/preversion-essais/retour-consignes.mjs <ancienne image> <nouvelle image> <dossier des captures>
import { answer, bench, expectSame, note, sticky } from './banc.mjs';

const [older, newer, out] = process.argv.slice(2);
if (!older || !newer || !out) throw new Error('Usage : retour-consignes.mjs <ancienne image> <nouvelle image> <dossier>');
const check = (label, right, seen = '') => { note(label, right ? 'oui' : `NON ${JSON.stringify(seen)?.slice(0, 400)}`); if (!right) process.exitCode = 1; };

const [first, second, later] = [sticky('Accueil', -400, -100), sticky('Atelier', -100, -100), sticky('Clôture', 200, -100)];
const text = 'Lire le but\n• Écouter\n• Noter';
const marks = [[0, 4, 1], [5, 11, 6]];

await bench({ first: newer, out, names: ['Camille Martin'], objects: [first, second, later] }, async bed => {
  const { people: [owner], path, serve, read, open } = bed;
  const formats = { 'X-MonApp-Outline-Paragraphs': '1', 'X-MonApp-Outline-Frames': '1', 'X-MonApp-Outline-Nesting': '1', 'X-MonApp-Outline-Objects': '1' };
  const outline = async (method = 'GET', suffix = '', data, more = {}) => {
    const response = await owner.page.request.fetch(`${path}/presentation-outline${suffix}`, { method,
      headers: { ...formats, ...more, 'X-MonApp-Account': owner.user.id, Origin: new URL(owner.page.url()).origin }, ...(data && { data }) });
    return { status: response.status(), body: await response.json().catch(() => null) };
  };
  const steps = async () => (await outline()).body.outline;
  const add = async object => {
    const [{ version }, { revision, draftScope }] = [await steps(), await read()];
    return outline('PATCH', '', { action: 'add', kind: 'sticky', objectId: object.id, observedRevision: revision, expectedVersion: version, draftScope });
  };
  const instruction = async (object, marked = true) => {
    const { generation } = (await steps()).steps.find(({ id }) => id === object.id);
    const result = await outline('GET', `/instructions?objectId=${object.id}&generation=${generation}`, undefined, marked ? { 'X-MonApp-Outline-Marks': '1' } : {});
    return { generation, ...result.body };
  };
  const write = async object => {
    const [{ generation, instruction: { version }, outlineVersion }, { revision, draftScope }] = [await instruction(object), await read()];
    const result = await outline('PATCH', '/instructions', { objectId: object.id, generation, text, marks, expectedVersion: version, expectedOutlineVersion: outlineVersion, observedRevision: revision, draftScope });
    if (result.status >= 300) note('réponse', result.body);
    return result;
  };
  const styled = async object => (await instruction(object)).instruction;

  for (const object of [first, second]) {
    note(`étape ajoutée, ${object.text}`, answer(await add(object)));
    note(`consigne mise en forme, ${object.text}`, answer(await write(object)));
    check(`relue, ${object.text}`, JSON.stringify((await styled(object)).marks) === JSON.stringify(marks), await styled(object));
  }
  await open(owner, 'consignes-1-nouvelle');
  const before = await read();

  await serve(older);
  expectSame('ancienne : tableau relu à l’identique', await read(), before);
  check('ancienne : texte et listes lus', (await instruction(first, false)).instruction.text === text);
  await open(owner, 'consignes-2-ancienne');

  await serve(newer);
  for (const object of [first, second]) check(`plan intact là-bas : mise en forme revenue, ${object.text}`, JSON.stringify((await styled(object)).marks) === JSON.stringify(marks), await styled(object));

  await serve(older);
  note('ancienne : étape ajoutée', answer(await add(later)));
  await serve(newer);
  for (const object of [first, second]) {
    const { text: kept, marks: left } = await styled(object);
    check(`plan modifié là-bas : texte gardé, ${object.text}`, kept === text, kept);
    check(`plan modifié là-bas : mise en forme effacée, ${object.text}`, !left.length, left);
  }
  await open(owner, 'consignes-3-remise');
});
