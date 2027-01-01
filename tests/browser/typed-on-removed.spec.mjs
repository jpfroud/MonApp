// Un objet supprimé par quelqu’un pendant qu’on l’ouvre : aucune lettre ne se perd, et aucune n’agit sur le tableau.
import { expect, test } from '@playwright/test';
import { withoutGuides } from './support.mjs';
import { item, pair } from './undo-support.mjs';
import { canvasStage, enterVisit, visitorBoard, visitorCertificates } from './visitor-board.mjs';

const editor = page => page.getByTestId('canvas-text-editor');
const note = () => item('sticky', -80, -80, 160, 160, { text: 'Note' });

for (const [moment, first] of [['avant la première lettre', ''], ['après la première lettre', ' s']]) {
  const [rest, whole] = [first ? 'uite' : ' suite', 'Note suite'];

  test(`membre, objet supprimé ${moment} : tout revient par « Texte non ajouté »`, async ({ page, browser, baseURL }) => {
    await withoutGuides(page);
    const object = note();
    const f = await pair({ page, browser, baseURL }, [object]);
    try {
      await page.mouse.dblclick(...f.at(0, 0));
      await expect(editor(page)).toBeFocused();
      await page.keyboard.press('Control+End');
      if (first) await page.keyboard.type(first);
      await f.write({ kind: 'delete', objectId: object.id });
      await expect(editor(page)).toHaveCount(0);
      await page.keyboard.type(rest);
      const returned = page.getByRole('dialog', { name: 'Texte non ajouté', exact: true });
      await expect(returned.getByRole('textbox')).toHaveValue(whole);
      expect(await f.read()).toEqual([]);
    } finally { await f.close(); }
  });

  test(`visiteur, objet supprimé ${moment} : tout revient dans son brouillon`, async ({ browser }) => {
    test.skip(!visitorCertificates, 'Demande les certificats jetables.');
    const object = note();
    const board = await visitorBoard(browser, { objects: [object] });
    try {
      const { address } = await board.link({});
      const guest = await board.open();
      await enterVisit(guest, address, { name: 'Vera' });
      // Avant, la page n’a pas encore le droit d’écrire : un double-clic donné dès l’apparition du tableau n’ouvre rien.
      await expect(guest.getByText('En direct', { exact: true })).toBeAttached();
      const member = await board.member();
      await (await canvasStage(guest)).dblclick(0, 0);
      await expect(editor(guest)).toBeFocused();
      await guest.keyboard.press('Control+End');
      if (first) await guest.keyboard.type(first);
      await member.erase(object.id);
      await expect(editor(guest)).toHaveCount(0);
      await guest.keyboard.type(rest);
      const drafts = guest.locator('textarea[readonly]');
      await expect(drafts).toHaveCount(1);
      await expect(drafts).toHaveValue(whole);
      await expect(guest.getByText('Votre texte n’est pas enregistré. Copiez-le avant de fermer le brouillon.')).toBeVisible();
      expect((await board.scene()).objects).toEqual([]);
    } finally { await board.close(); }
  });
}

const openField = async (page, f) => { await page.mouse.dblclick(...f.at(0, 0)); await expect(editor(page)).toBeFocused(); };
const cases = {
  'champ ouvert, aucune touche': openField,
  'clic dans le champ': async (page, f) => { await openField(page, f); await page.mouse.click(...f.at(0, 0)); },
  'saut de ligne': async (page, f) => { await openField(page, f); await page.keyboard.press('Control+End'); await page.keyboard.press('Enter'); },
  'tout le texte choisi': async (page, f) => { await openField(page, f); await page.keyboard.press('Control+a'); },
  'texte tapé, puis deux secondes de pause': async (page, f) => { await openField(page, f); await page.keyboard.type('Bonjour'); await page.waitForTimeout(2000); },
  'objet choisi, puis première lettre': async (page, f) => { await page.mouse.click(...f.at(0, 0)); await page.waitForTimeout(400); await page.keyboard.type('x'); await expect(editor(page)).toBeFocused(); },
  'texte annulé dans le champ': async (page, f) => { await openField(page, f); await page.keyboard.type('Bonjour'); await page.keyboard.press('Control+z'); await page.waitForTimeout(100); await expect(editor(page)).toBeFocused(); },
  'gras à la souris': async (page, f) => {
    await openField(page, f);
    await page.keyboard.press('Control+a');
    await page.getByRole('button', { name: 'Gras', exact: true }).click();
    await expect(editor(page)).toBeFocused();
  },
  'ouvert par « Modifier le texte »': async (page, f) => {
    await page.mouse.click(...f.at(0, 0), { button: 'right' });
    await page.getByRole('menuitem', { name: 'Modifier le texte' }).click();
    await expect(editor(page)).toBeFocused();
  },
  'carte': openField,
  'ligne': openField,
  'objet verrouillé': openField,
};
for (const [name, act] of Object.entries(cases)) test(`${name} : la suite tapée revient, et rien n’agit sur le tableau`, async ({ page, browser, baseURL }) => {
  await withoutGuides(page);
  const object = name === 'ligne' ? item('line', -150, 0, 300, 0, { text: 'Lien', color: '#28303b' })
    : name === 'carte' ? item('card', -120, -80, 240, 160, { text: 'Note' }) : note();
  const f = await pair({ page, browser, baseURL }, [object]);
  try {
    await act(page, f);
    await f.write(name === 'objet verrouillé' ? { kind: 'update', objectId: object.id, patch: { locked: true } } : { kind: 'delete', objectId: object.id });
    await expect(editor(page)).toHaveCount(0);
    const before = await f.read();
    // « n » poserait un post-it.
    await page.keyboard.type(' ne perds rien', { delay: 20 });
    const returned = page.getByRole('dialog', { name: 'Texte non ajouté', exact: true });
    await expect(returned.getByRole('textbox')).toHaveValue(/ ne perds rien$/u);
    expect(await f.read()).toEqual(before);
    await expect(page.getByRole('group', { name: 'Créer un post-it', exact: true })).toHaveCount(0);
  } finally { await f.close(); }
});

test('champ ouvert sur un objet supprimé, puis une pause sans rien taper : rien ne s’affiche, et les raccourcis reprennent', async ({ page, browser, baseURL }) => {
  await withoutGuides(page);
  const object = note();
  const f = await pair({ page, browser, baseURL }, [object]);
  try {
    await page.mouse.dblclick(...f.at(0, 0));
    await expect(editor(page)).toBeFocused();
    await f.write({ kind: 'delete', objectId: object.id });
    await expect(editor(page)).toHaveCount(0);
    await page.waitForTimeout(1700);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.keyboard.press('n');
    await expect(page.getByRole('group', { name: 'Créer un post-it', exact: true })).toBeVisible();
  } finally { await f.close(); }
});
