import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { sceneBounds } from '../../server/shape-rotation.mjs';
import { parseTableText } from '../../server/table-text.mjs';
import { readTemplateCatalog } from '../../server/template-catalog.mjs';
import { openAtStartView, openExport, registerByApi } from './support.mjs';

const button = (view, name) => view.getByRole('button', { name, exact: true });
const catalog = readTemplateCatalog();
/** Le texte d’un SVG se découpe en lignes et en mots : on compare les lettres. */
const letters = text => text.replace(/<[^>]+>/gu, '').replace(/&quot;/gu, '"').replace(/&#39;|&apos;/gu, '’').replace(/&amp;/gu, '&').replace(/\s/gu, '');

test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });

// Par petits groupes, que la CI répartit entre ses machines.
test.describe.configure({ mode: 'parallel' });
const share = 12;
for (const language of ['fr', 'en']) for (let first = 0; first < catalog.length; first += share) {
  const group = catalog.slice(first, first + share).map(template => language === 'fr' ? template : template.translations[language]);
  test(`${language} : de « ${group[0].name} » à « ${group.at(-1).name} », chaque modèle s’ouvre, se modifie et s’exporte`, async ({ page }) => {
    test.setTimeout(180_000);
    await registerByApi(page, 'Anne Coquille');
    const { user } = await (await page.request.get('/api/auth/me')).json();
    for (const { id, name, payload } of group) {
      const { objects } = JSON.parse(payload);
      const response = await page.request.post(`/api/templates/${id}/boards`, { data: { name: 'Atelier' }, headers: { 'X-Canevif-Account': user.id, 'X-Canevif-Language': language } });
      expect(response.status(), name).toBe(201);
      const { board } = await response.json();
      const box = sceneBounds(objects), zoom = Math.floor(Math.min(1200 / box.w, 640 / box.h) * 16) / 16;
      const view = { x: Math.round(box.x + box.w / 2), y: Math.round(box.y + box.h / 2), zoom };
      await openAtStartView(page, board.id, view);

      // Le titre du modèle s’écrit comme tout autre texte.
      const title = objects.find(({ type }) => type === 'text');
      const canvas = await page.getByTestId('board-canvas').boundingBox();
      await page.mouse.dblclick(canvas.x + canvas.width / 2 + (title.x + 40 - view.x) * zoom, canvas.y + canvas.height / 2 + (title.y + title.h / 2 - view.y) * zoom);
      await expect(page.locator('[contenteditable="true"], textarea').first(), name).toBeFocused();
      await page.keyboard.press('ControlOrMeta+a');
      await page.keyboard.type('Atelier du jeudi');
      await page.keyboard.press('Escape');
      const texts = async () => (await (await page.request.get(`/api/boards/${board.id}`)).json()).objects;
      await expect.poll(async () => (await texts()).find(object => object.id === title.id || object.text === 'Atelier du jeudi')?.text, name).toBe('Atelier du jeudi');
      expect(await texts(), name).toHaveLength(objects.length);

      // Le fichier contient le nouveau titre et tous les textes des post-it, des formes, des zones et des tableaux.
      await button(page, 'Options du tableau').click();
      const menu = await openExport(page, 'Exporter en SVG');
      const [file] = await Promise.all([page.waitForEvent('download'), button(menu, 'Exporter en SVG').click()]);
      const drawing = letters(await readFile(await file.path(), 'utf8'));
      const shown = objects.filter(({ id: other, text }) => text && other !== title.id)
        .flatMap(({ type, text }) => type === 'table' ? parseTableText(text).flat() : ['text', 'sticky', 'rect', 'ellipse', 'frame'].includes(type) ? [text] : []);
      const missing = ['Atelier du jeudi', ...shown]
        .filter(text => !drawing.includes(letters(text)));
      expect(missing, name).toEqual([]);
    }
  });
}
