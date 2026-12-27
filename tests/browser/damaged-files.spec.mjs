import { expect, test } from '@playwright/test';
import { createBoardByApi, registerByApi } from './support.mjs';

async function drop(page, name, type, bytes) {
  await page.evaluate(({ name, type, bytes }) => {
    const data = new DataTransfer();
    data.items.add(new File([new Uint8Array(bytes)], name, { type }));
    const canvas = document.querySelector('[data-testid="board-canvas"]');
    for (const kind of ['dragenter', 'dragover', 'drop']) canvas.dispatchEvent(new DragEvent(kind, { bubbles: true, cancelable: true, clientX: 600, clientY: 400, dataTransfer: data }));
  }, { name, type, bytes: [...bytes] });
}

test('une image abîmée le dit en français, un CSV d’Excel se dépose et s’importe avec ses accents', async ({ page }) => {
  await registerByApi(page, 'Anne Fichier');
  const id = await createBoardByApi(page, 'Fichiers');
  await page.goto(`/?board=${id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await drop(page, 'photo.png', 'image/png', Buffer.from('pas une image'));
  await expect(page.getByText('Cette image est illisible. Le fichier est peut-être abîmé ou incomplet.')).toBeVisible();

  const sheet = Buffer.from('Tâche;Échéance\r\nPréparer la réunion;mardi\r\n', 'latin1');
  await drop(page, 'suivi.csv', 'text/csv', sheet);
  const objects = async () => (await (await page.request.get(`/api/boards/${id}`)).json()).objects;
  await expect.poll(async () => (await objects()).map(({ type }) => type)).toEqual(['video']);
  await page.getByTestId('board-csv-file').setInputFiles({ name: 'suivi.csv', mimeType: 'text/csv', buffer: sheet });
  await expect.poll(async () => (await objects()).find(({ type }) => type === 'table')?.text ?? '').toContain('Préparer la réunion');
});
