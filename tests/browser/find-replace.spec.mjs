import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { openBoardSearch, register, searchChoice, selectFromSearch, share } from './support.mjs';

test('word and type filters support atomic text replacement and keep a concurrent edit', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const peer = await context.newPage();
    const peerEmail = await register(peer, 'Ayla Masson');
    await register(page, 'Mehdi Duval');
    let hold = false;
    let sendHeld;
    await page.routeWebSocket(url => url.pathname.endsWith('/live'), route => {
      const server = route.connectToServer();
      route.onMessage(message => {
        if (hold && JSON.parse(String(message)).type === 'op-batch') { sendHeld = () => server.send(message); return; }
        server.send(message);
      });
    });
    const note = (text, x, options) => ({ id: randomUUID(), type: 'sticky', x, y: 0, w: 185, h: 130, text, ...options });
    const first = note('Plan plan PLAN planifier', 20);
    const second = note('Un plan de secours', 250);
    const locked = note('Plan verrouillé', 490, { locked: true });
    const label = note('Plan de l’équipe', 710, { type: 'text' });
    const result = await page.request.post('/api/boards/import', { data: { name: 'Relecture atelier', objects: [first, second, locked, label] } });
    expect(result.status()).toBe(201);
    const { board } = await result.json();
    const path = `/api/boards/${board.id}`;
    const boardUrl = `/?board=${board.id}`;
    const texts = async () => Object.fromEntries((await (await page.request.get(path)).json()).objects.map(object => [object.id, object.text]));
    const expected = { [first.id]: first.text, [second.id]: second.text, [locked.id]: locked.text, [label.id]: label.text };
    await page.goto(boardUrl);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    await share(page, peerEmail, 'editor');
    await peer.goto(boardUrl);
    await expect(peer.locator('#connection-status')).toContainText('En direct');

    const outline = page.getByRole('complementary', { name: 'Rechercher' });
    await page.keyboard.press('Control+f');
    await outline.getByRole('searchbox', { name: 'Rechercher un objet' }).fill('Plan');
    await searchChoice(outline, 'Type', 'Post-it').click();
    const matchCase = outline.getByRole('button', { name: 'Respecter la casse', exact: true });
    await matchCase.click();
    await outline.getByRole('button', { name: 'Mot entier', exact: true }).click();
    await expect(outline.locator('.outline-list li')).toHaveCount(2);
    await outline.getByRole('button', { name: 'Remplacer du texte', exact: true }).click();
    const replacement = outline.getByRole('textbox', { name: 'Remplacer par', exact: true });
    await replacement.fill('Révision $&');
    await outline.locator('.outline-list').getByRole('button', { name: /^Plan plan PLAN/ }).click();
    await outline.getByRole('button', { name: 'Remplacer', exact: true }).click();
    await expect.poll(texts).toEqual({ ...expected, [first.id]: 'Révision $& plan PLAN planifier' });
    const undo = page.getByRole('button', { name: 'Annuler (Ctrl+Z)', exact: true });
    await undo.click();
    await expect.poll(texts).toEqual(expected);

    await matchCase.click();
    await expect(matchCase).toHaveAttribute('aria-pressed', 'false');
    await replacement.fill('Synthèse');
    hold = true;
    const replaceAll = outline.getByRole('button', { name: 'Tout remplacer', exact: true });
    await replaceAll.click();
    await expect.poll(() => Boolean(sendHeld)).toBe(true);
    await selectFromSearch(peer, /^Un plan de secours/, { properties: true });
    const peerText = peer.getByRole('textbox', { name: 'Texte', exact: true });
    await peerText.fill('Un plan urgent');
    await peerText.blur();
    const concurrent = { ...expected, [second.id]: 'Un plan urgent' };
    await expect.poll(texts).toEqual(concurrent);
    hold = false;
    sendHeld();
    await expect(page.getByText('Le texte d’un objet vient de changer. Relisez-le avant de réessayer.', { exact: true })).toBeVisible();
    await expect.poll(texts).toEqual(concurrent);
    await expect(undo).toBeDisabled();
    await expect(replacement).toHaveValue('Synthèse');

    await replaceAll.click();
    const replaced = { ...concurrent, [first.id]: 'Synthèse Synthèse Synthèse planifier', [second.id]: 'Un Synthèse urgent' };
    await expect.poll(texts).toEqual(replaced);
    await expect(peerText).toHaveValue(replaced[second.id]);
    await undo.click();
    await expect.poll(texts).toEqual(concurrent);
    await page.getByRole('button', { name: 'Rétablir (Ctrl+Maj+Z)', exact: true }).click();
    await expect.poll(texts).toEqual(replaced);
    await peerText.fill('Texte ajusté après remplacement');
    await peerText.blur();
    const afterRedo = { ...replaced, [second.id]: 'Texte ajusté après remplacement' };
    await expect.poll(texts).toEqual(afterRedo);
    await undo.click();
    // Avant la 1.0.6, un seul texte récrit par une autre personne empêchait de rendre tous les autres (lot 136).
    await expect(page.getByText('Un objet changé ou supprimé depuis par une autre personne reste tel quel.', { exact: true })).toBeVisible();
    await expect.poll(texts).toEqual({ ...concurrent, [second.id]: 'Texte ajusté après remplacement' });
    await expect(undo).toBeDisabled();
    await share(page, peerEmail, 'viewer');
    await openBoardSearch(peer);
    await expect(peer.getByRole('button', { name: 'Remplacer du texte', exact: true })).toHaveCount(0);
  } finally { await context.close(); }
});
