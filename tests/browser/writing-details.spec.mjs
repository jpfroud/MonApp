import { expect, test } from '@playwright/test';
import { bold, field, shared } from './writing-support.mjs';

const button = (page, name) => page.getByRole('button', { name, exact: true });
const paste = (page, text) => page.evaluate(value => {
  const data = new DataTransfer();
  data.setData('text/plain', value);
  const event = new Event('paste', { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'clipboardData', { value: data });
  document.activeElement.dispatchEvent(event);
}, text);
/** Place du curseur peint, et cadre de l’objet, à l’écran. */
const caretAt = page => page.locator('.canevif-canvas__caret-layer i').first().evaluate(mark => { const { x, y, height } = mark.getBoundingClientRect(); return { x, y, height }; });

const long = Array.from({ length: 14 }, (_, index) => `ligne ${index + 1}`).join('\n');
for (const [name, object] of [['post-it', { fontSize: 24 }], ['rectangle', { type: 'rect', color: undefined, fill: '#ffffff', fontSize: 24 }]]) {
  test(`${name} trop petit pour son texte : la ligne où l’on écrit reste visible (A30)`, async ({ page, browser, baseURL }) => {
    const board = await shared(page, browser, baseURL, [{ text: long, ...object }]);
    try {
      await board.open();
      await page.keyboard.type(' fin');
      const [, top] = board.at(0, -100), [, bottom] = board.at(0, 100);
      const last = await caretAt(page);
      expect(last.y).toBeGreaterThan(top);
      expect(last.y + last.height).toBeLessThanOrEqual(bottom + 1);
      // La dernière ligne est vraiment peinte là où se tient le curseur : l’effacer change ces pixels.
      const around = { x: last.x - 60, y: last.y, width: 58, height: last.height };
      const written = await page.screenshot({ clip: around });
      for (let index = 0; index < 4; index += 1) await page.keyboard.press('Backspace');
      expect(Buffer.compare(written, await page.screenshot({ clip: around }))).not.toBe(0);
      await page.keyboard.press('ControlOrMeta+Home');
      const first = await caretAt(page);
      expect(first.y).toBeGreaterThanOrEqual(top);
      expect(first.y).toBeLessThan(top + 60);
      await page.keyboard.press('Escape');
      await expect.poll(() => board.text()).toBe(long);
    } finally { await board.close(); }
  });
}

test('texte refermé vide : rien ne reste sur le tableau, et Annuler revient au geste d’avant (A53)', async ({ page, browser, baseURL }) => {
  const board = await shared(page, browser, baseURL, [{ text: 'Un' }]);
  try {
    await page.mouse.click(...board.at());
    await page.keyboard.press('ArrowRight');
    await expect.poll(async () => (await board.scene())[0].x).toBe(-99);
    await page.keyboard.press('Escape');
    await page.keyboard.press('t');
    await page.mouse.click(...board.at(250, 150));
    await expect(field(page)).toBeFocused();
    await expect.poll(async () => (await board.scene()).length).toBe(2);
    await page.keyboard.press('Escape');
    await expect(field(page)).toHaveCount(0);
    await expect.poll(async () => (await board.scene()).length).toBe(1);
    await page.keyboard.press('ControlOrMeta+z');
    await expect.poll(async () => (await board.scene())[0].x).toBe(-100);
  } finally { await board.close(); }
});

async function chooseBoth(page, board) {
  await page.mouse.click(...board.at(0, -85));
  await page.keyboard.down('Shift');
  await page.mouse.click(...board.at(260, -85));
  await page.keyboard.up('Shift');
}
/** Le gras de tout le texte, relu après rechargement. */
async function boldAt(page, board, x) {
  await page.reload();
  await expect(page.getByText('En direct', { exact: true })).toBeAttached();
  await page.mouse.click(...board.at(x, -85));
  return button(page, 'Gras').getAttribute('aria-pressed');
}
for (const [name, kind] of [['textes', { type: 'text', color: undefined }], ['post-it', {}]]) {
  test(`gras sur deux ${name}, dont un a déjà un mot en gras : tous les mots suivent, en une annulation (A70)`, async ({ page, browser, baseURL }) => {
    const board = await shared(page, browser, baseURL, [{ text: 'Un mot', ...kind }, { text: 'Autre', x: 160, ...kind }], [bold('Un mot', 0, 2)]);
    try {
      await chooseBoth(page, board);
      await expect(button(page, 'Gras')).toHaveAttribute('aria-pressed', 'mixed');
      await button(page, 'Gras').click();
      await expect(button(page, 'Gras')).toHaveAttribute('aria-pressed', 'true');
      await button(page, 'Gras').click();
      await expect(button(page, 'Gras')).toHaveAttribute('aria-pressed', 'false');
      await page.getByTestId('board-canvas').press('ControlOrMeta+z');
      await expect(button(page, 'Gras')).toHaveAttribute('aria-pressed', 'true');
      await page.getByTestId('board-canvas').press('ControlOrMeta+z');
      await expect(button(page, 'Gras')).toHaveAttribute('aria-pressed', 'mixed');
      await page.getByTestId('board-canvas').press('ControlOrMeta+Shift+z');
      await expect(button(page, 'Gras')).toHaveAttribute('aria-pressed', 'true');
      expect(await boldAt(page, board, 0)).toBe('true');
      expect(await boldAt(page, board, 260)).toBe('true');
    } finally { await board.close(); }
  });
}

test('gras sur un texte déjà mis en forme et un nœud de carte mentale : le nœud suit toujours', async ({ page, browser, baseURL }) => {
  const board = await shared(page, browser, baseURL, [{ text: 'Un mot', type: 'text', color: undefined },
    { type: 'rect', color: undefined, text: 'Nœud', x: 160, y: -100, w: 180, h: 64, fill: '#ffffff', stroke: '#424b78', mindMapParentId: null }], [bold('Un mot', 0, 2)]);
  try {
    await chooseBoth(page, board);
    await button(page, 'Gras').click();
    await expect.poll(async () => (await board.scene()).map(({ fontWeight }) => fontWeight)).toEqual(['bold', 'bold']);
  } finally { await board.close(); }
});

test('« Appliquer le style » porte la police, le souligné et le barré, en une annulation (A72)', async ({ page, browser, baseURL }) => {
  const styled = { version: 1, label: { basis: 'Modèle', defaults: { family: 'serif', underline: true } } };
  const board = await shared(page, browser, baseURL, [{ text: 'Modèle', type: 'text', color: undefined, fontWeight: 'bold' }, { text: 'Autre', x: 160, type: 'text', color: undefined }], [styled]);
  try {
    await page.mouse.click(...board.at(0, -85));
    await page.keyboard.press('Control+Alt+c');
    await page.mouse.click(...board.at(260, -85));
    await page.keyboard.press('Control+Alt+v');
    await expect(button(page, 'Gras')).toHaveAttribute('aria-pressed', 'true');
    await button(page, 'Format du texte').click();
    await expect(button(page, 'Souligner')).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Escape');
    await page.getByTestId('board-canvas').press('ControlOrMeta+z');
    await expect(button(page, 'Gras')).toHaveAttribute('aria-pressed', 'false');
    await button(page, 'Format du texte').click();
    await expect(button(page, 'Souligner')).toHaveAttribute('aria-pressed', 'false');
    await page.keyboard.press('Escape');
    await page.getByTestId('board-canvas').press('ControlOrMeta+Shift+z');
    await expect(button(page, 'Gras')).toHaveAttribute('aria-pressed', 'true');
    await button(page, 'Format du texte').click();
    await expect(button(page, 'Souligner')).toHaveAttribute('aria-pressed', 'true');
  } finally { await board.close(); }
});

test('le bouton du lien se pose au-dessus des étiquettes d’un post-it (A58)', async ({ page, browser, baseURL }) => {
  const board = await shared(page, browser, baseURL, [{ text: 'Un', linkUrl: 'https://exemple.fr/', tags: ['Urgent', 'Marketing', 'Juridique', 'Finance'] }]);
  try {
    const link = page.getByRole('link', { name: /Ouvrir le lien associé/u });
    await expect(link).toHaveCount(1);
    await expect(link).toBeVisible();
    const box = await link.boundingBox();
    const [, bottom] = board.at(0, 100);
    expect(box.y + box.height).toBeLessThan(bottom - 22);
  } finally { await board.close(); }
});

test('coller deux lignes sans liaison : le message dit d’attendre la liaison (D8)', async ({ page, browser, baseURL }) => {
  const board = await shared(page, browser, baseURL, [{ text: 'Un' }]);
  try {
    await board.network.down();
    await expect(page.getByText('En direct', { exact: true })).toHaveCount(0);
    await page.mouse.click(...board.at(300, 200));
    await paste(page, 'ligne un\nligne deux');
    await expect(page.getByText('Sans liaison, ce contenu ne peut pas se coller. Collez-le de nouveau au retour de la liaison.')).toBeVisible();
  } finally { await board.close(); }
});

test('mode privé : des lignes collées deviennent des post-it privés, et trop de lignes se dit (A64)', async ({ page, browser, baseURL }) => {
  const board = await shared(page, browser, baseURL, [{ text: 'Un' }]);
  try {
    expect((await page.request.post(`/api/boards/${board.id}/private-workshop`, { data: { action: 'start', anonymous: false, allowOthersToClose: false } })).ok()).toBe(true);
    await expect(page.getByRole('region', { name: 'Mode privé en cours', exact: true })).toBeVisible();
    await page.mouse.click(...board.at(300, 200));
    await paste(page, Array.from({ length: 250 }, (_, index) => `idée ${index}`).join('\n'));
    await expect(page.getByText('En mode privé, chaque ligne devient un post-it : 100 post-it au plus.')).toBeVisible();
    await paste(page, 'idée une\nidée deux');
    await expect.poll(async () => JSON.stringify(await (await page.request.get(`/api/boards/${board.id}/private-workshop`)).json())).toMatch(/idée une.*idée deux|idée deux.*idée une/u);
    expect(JSON.stringify(await board.scene())).not.toContain('idée');
  } finally { await board.close(); }
});

test('double-clic sur « Tout remplacer » : le message dit ce qui a été remplacé (A44)', async ({ page, browser, baseURL }) => {
  const board = await shared(page, browser, baseURL, [{ text: 'chat un' }, { text: 'chat deux', x: 160 }]);
  try {
    await page.keyboard.press('ControlOrMeta+f');
    await page.getByRole('searchbox').first().fill('chat');
    await button(page, 'Remplacer du texte').click();
    await page.getByRole('textbox', { name: /Remplacer|Remplacement/u }).first().fill('chien');
    await button(page, 'Tout remplacer').dblclick();
    await expect.poll(async () => (await board.scene()).map(({ text }) => text).sort()).toEqual(['chien deux', 'chien un']);
    await expect(page.getByText('Texte remplacé dans 2 objets.')).toBeVisible();
    await expect(page.getByText('Commande non appliquée', { exact: false })).toHaveCount(0);
  } finally { await board.close(); }
});

test('« 3.14 » n’est pas une adresse de lien (A23)', async ({ page, browser, baseURL }) => {
  const board = await shared(page, browser, baseURL, [{ text: 'Pi' }]);
  try {
    await page.mouse.click(...board.at());
    await button(page, 'Lien du texte').click();
    const address = page.getByRole('textbox', { name: 'Adresse', exact: false }).first();
    await address.fill('3.14');
    await address.press('Enter');
    await expect(address).toBeVisible();
    await expect(page.getByRole('alert')).toBeVisible();
  } finally { await board.close(); }
});

/** Safari annonce la touche qui valide un mot japonais après la fin de sa composition, avec le code 229. */
const confirmWord = (page, key = 'Enter') => page.evaluate(name => {
  const event = new KeyboardEvent('keydown', { key: name, code: name, bubbles: true, cancelable: true });
  Object.defineProperty(event, 'keyCode', { value: 229 });
  document.activeElement.dispatchEvent(event);
}, key);

test('l’Entrée de Safari qui valide un mot japonais ne ferme ni le nom du tableau ni un titre de zone (A42)', async ({ page, browser, baseURL }) => {
  const board = await shared(page, browser, baseURL, [{ type: 'frame', text: 'Zone', color: undefined, x: -300, y: -100, w: 400, h: 300 }]);
  try {
    await page.mouse.dblclick(...board.at(-280, -110));
    await expect(field(page)).toBeFocused();
    await confirmWord(page);
    await confirmWord(page, 'Escape');
    await expect(field(page)).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(field(page)).toHaveCount(0);
    await button(page, 'Renommer le tableau').or(page.locator('.board-title button')).first().click();
    const name = page.getByRole('textbox', { name: 'Nom du tableau', exact: true });
    await expect(name).toBeFocused();
    await confirmWord(page);
    await expect(name).toBeFocused();
    await name.press('Enter');
    await expect(name).toHaveCount(0);
  } finally { await board.close(); }
});
