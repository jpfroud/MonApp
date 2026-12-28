/**
 * Un fichier de 8 Mio envoyé puis repris depuis la page, sur une liaison à 1 Mbit/s (125 000 octets par seconde). Environ deux minutes et demie. À la main :
 *   CANEVIF_TEST_DIR=scripts/agent/essais scripts/agent/browser-suite.sh fichier-lent
 */
import { randomBytes } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { createBoardByApi, openAtStartView, registerByApi } from '../../../tests/browser/support.mjs';

test('8 Mio à 1 Mbit/s, dans les deux sens', async ({ page }) => {
  test.setTimeout(400_000);
  await registerByApi(page, 'Anne Lente');
  const id = await createBoardByApi(page, 'Liaison lente');
  await openAtStartView(page, id);
  // Un son sans compression, juste sous la limite : rien ne l’allège en route.
  const size = 8 * 1024 * 1024, bytes = randomBytes(size);
  bytes.write('RIFF'); bytes.writeUInt32LE(size - 8, 4); bytes.write('WAVEfmt ', 8); bytes.writeUInt32LE(16, 16); bytes.writeUInt16LE(1, 20); bytes.writeUInt16LE(1, 22);
  bytes.writeUInt32LE(8000, 24); bytes.writeUInt32LE(16_000, 28); bytes.writeUInt16LE(2, 32); bytes.writeUInt16LE(16, 34); bytes.write('data', 36); bytes.writeUInt32LE(size - 44, 40);
  const encoded = bytes.toString('base64');
  const file = await page.evaluateHandle(content => new File([Uint8Array.from(atob(content), sign => sign.charCodeAt(0))], 'Son.wav', { type: 'audio/wav' }), encoded);
  const line = await page.context().newCDPSession(page);
  await line.send('Network.enable');
  await line.send('Network.emulateNetworkConditions', { offline: false, latency: 60, downloadThroughput: 125_000, uploadThroughput: 125_000 });
  const files = async () => (await (await page.request.get(`/api/boards/${id}`)).json()).objects.filter(({ type }) => type === 'video');
  let since = Date.now();
  await page.getByTestId('board-canvas').evaluate((surface, dropped) => {
    const data = new DataTransfer();
    data.items.add(dropped);
    const box = surface.getBoundingClientRect();
    surface.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: data, clientX: box.x + box.width / 2, clientY: box.y + box.height / 2 }));
  }, file);
  await expect.poll(async () => (await files()).length, { timeout: 180_000, intervals: [1000] }).toBe(1);
  console.log('envoi, secondes :', Math.round((Date.now() - since) / 1000));
  const [{ attachmentId }] = await files();
  since = Date.now();
  const received = await page.evaluate(async path => {
    const { user } = await (await fetch('/api/auth/me')).json();
    const response = await fetch(path, { headers: { 'X-Canevif-Account': user.id } });
    return { status: response.status, size: (await response.blob()).size };
  }, `/api/boards/${id}/attachments/${attachmentId}`);
  console.log('reprise, secondes :', Math.round((Date.now() - since) / 1000));
  expect(received).toEqual({ status: 200, size });
  expect(Date.now() - since).toBeGreaterThan(50_000);
});
