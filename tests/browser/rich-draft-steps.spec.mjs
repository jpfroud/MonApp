import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { openAtStartView, registerByApi } from './support.mjs';

const field = page => page.getByTestId('canvas-text-editor');
const text = 'Une idee claire';

/** Une note au centre, « idee » en gras, ouverte par un double-clic. */
async function writing(page) {
  await page.setViewportSize({ width: 1300, height: 840 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await registerByApi(page, 'Anne Étapes');
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const headers = { 'X-Canevif-Account': user.id };
  const item = { id: randomUUID(), type: 'sticky', text, x: -100, y: -100, w: 200, h: 200 };
  const imported = await page.request.post('/api/boards/import', { headers, data: { format: 'canevif-board', version: 2, name: 'Étapes',
    scene: { objects: [item], textFormats: [{ objectId: item.id, format: { version: 1, label: { basis: text, runs: [{ start: 4, end: 8, bold: true }] } } }] } } });
  expect(imported.status()).toBe(201);
  const { board: { id } } = await imported.json();
  await openAtStartView(page, id);
  const box = await page.getByTestId('board-canvas').boundingBox();
  await page.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2);
  await expect(field(page)).toBeFocused();
  return async () => {
    const archive = await (await page.request.get(`/api/boards/${id}/native-archive`, { headers: { ...headers, 'X-Canevif-Native-Archive-Version': '2' } })).json();
    const { basis, runs, list } = archive.textFormats[0]?.format.label ?? {};
    return { text: (archive.objects ?? archive.scene?.objects)[0].text, basis, runs, list: list?.length };
  };
}
const choose = (page, start, end) => field(page).evaluate((area, range) => area.setSelectionRange(...range), [start, end]);
const save = async page => { await page.keyboard.press('ControlOrMeta+Enter'); await expect(field(page)).toHaveCount(0); };

test('après une frappe, Ctrl+Z défait aussi la mise en forme, et Ctrl+Maj+Z la rend', async ({ page }) => {
  const saved = await writing(page);
  await choose(page, 0, 3);
  await page.keyboard.press('ControlOrMeta+b');
  await page.keyboard.press('ControlOrMeta+End');
  await page.keyboard.type(' ici');
  await expect(field(page)).toHaveValue(`${text} ici`);
  await page.keyboard.press('ControlOrMeta+z');
  await expect(field(page)).toHaveValue(text);
  await page.keyboard.press('ControlOrMeta+z');
  await page.keyboard.press('ControlOrMeta+z');
  await expect(field(page)).toHaveValue(text);
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect(field(page)).toHaveValue(`${text} ici`);
  await page.keyboard.press('ControlOrMeta+z');
  await page.keyboard.press('ControlOrMeta+z');
  await page.keyboard.press('ControlOrMeta+End');
  await page.keyboard.type('.');
  await save(page);
  await expect.poll(saved).toEqual({ text: `${text}.`, basis: `${text}.`, runs: [{ start: 4, end: 8, bold: true }], list: undefined });
});

test('une liste tapée puis complétée se défait d’étape en étape', async ({ page }) => {
  const saved = await writing(page);
  await choose(page, 0, 0);
  await page.keyboard.type('- Oui, ');
  await expect(field(page)).toHaveValue(`Oui, ${text}`);
  // La frappe, la mise en liste, puis le tiret.
  for (let step = 0; step < 5; step += 1) await page.keyboard.press('ControlOrMeta+z');
  await expect(field(page)).toHaveValue(text);
  await page.keyboard.press('ControlOrMeta+End');
  await page.keyboard.type('!');
  await save(page);
  await expect.poll(saved).toEqual({ text: `${text}!`, basis: `${text}!`, runs: [{ start: 4, end: 8, bold: true }], list: undefined });
});

test('couper puis coller un passage garde son gras', async ({ page, browserName }) => {
  const saved = await writing(page);
  await choose(page, 3, 8);
  // Le presse-papiers du Firefox d’essai ne garde que le texte, copie comprise : les deux gestes y partagent leurs données.
  const kept = browserName === 'firefox';
  const send = type => field(page).evaluate((area, name) => {
    const clipboardData = new DataTransfer();
    for (const [format, data] of window.keptClipboard ?? []) clipboardData.setData(format, data);
    document.addEventListener(name, event => { window.keptClipboard = [...event.clipboardData.types].map(format => [format, event.clipboardData.getData(format)]); }, { once: true });
    area.dispatchEvent(new ClipboardEvent(name, { clipboardData, bubbles: true, cancelable: true }));
  }, type);
  await (kept ? send('cut') : page.keyboard.press('ControlOrMeta+x'));
  await expect(field(page)).toHaveValue('Une claire');
  await page.keyboard.press('ControlOrMeta+End');
  await (kept ? send('paste') : page.keyboard.press('ControlOrMeta+v'));
  await expect(field(page)).toHaveValue('Une claire idee');
  await save(page);
  await expect.poll(saved).toEqual({ text: 'Une claire idee', basis: 'Une claire idee', runs: [{ start: 11, end: 15, bold: true }], list: undefined });
});
