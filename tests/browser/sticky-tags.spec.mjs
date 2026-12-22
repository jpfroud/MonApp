import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { openBoardSearch, register, searchChoice, share, showBoardOptionsGroup, showObjectProperties } from './support.mjs';

test('sticky tags are searchable, reusable and protected from stale concurrent edits', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const peer = await context.newPage();
    const peerEmail = await register(peer, 'Nina Dupré');
    await register(page, 'Léo Perez');
    let hold = false;
    let sendHeld;
    await page.routeWebSocket(url => url.pathname.endsWith('/live'), route => {
      const socket = route.connectToServer();
      route.onMessage(message => {
        const data = JSON.parse(String(message));
        if (hold && data.type === 'op' && data.op?.patch?.tags) { sendHeld = () => socket.send(message); return; }
        socket.send(message);
      });
    });
    const first = { id: randomUUID(), type: 'sticky', x: 20, y: 0, w: 230, h: 130, text: 'Évaluer les hypothèses' };
    const second = { ...first, id: randomUUID(), x: 300, text: 'Préparer la restitution', tags: ['Synthèse de terrain'] };
    const response = await page.request.post('/api/boards/import', { data: { name: 'Atelier de restitution', objects: [first, second] } });
    expect(response.status()).toBe(201);
    const { board } = await response.json();
    const url = `/?board=${board.id}`;
    const path = `/api/boards/${board.id}`;
    const saved = async () => (await (await page.request.get(path)).json()).objects.find(object => object.id === first.id).tags ?? [];
    await page.goto(url);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    await share(page, peerEmail, 'editor');
    await peer.goto(url);
    await expect(peer.locator('#connection-status')).toContainText('En direct');

    const openNote = async view => {
      await openBoardSearch(view);
      await view.locator('.outline-list').getByRole('button', { name: /^Évaluer les hypothèses/ }).click();
      await showObjectProperties(view, 'Étiquettes, liens et actions');
      return view.getByRole('region', { name: 'Étiquettes de la note' });
    };
    const tags = await openNote(page);
    const peerTags = await openNote(peer);
    const input = tags.getByRole('textbox', { name: 'Nouvelle étiquette' });
    const add = tags.getByRole('button', { name: 'Ajouter', exact: true });
    await tags.getByRole('button', { name: 'Étiquettes utilisées sur le tableau' }).click();
    await tags.getByRole('combobox', { name: 'Réutiliser une étiquette' }).selectOption('Synthèse de terrain');
    await expect.poll(saved).toEqual(['Synthèse de terrain']);
    await expect(peerTags.getByText('Synthèse de terrain', { exact: true })).toBeVisible();
    await input.fill('SYNTHÈSE DE TERRAIN');
    await expect(add).toBeDisabled();

    await input.fill('Sujet à vérifier');
    hold = true;
    await add.click();
    await expect.poll(() => Boolean(sendHeld)).toBe(true);
    await peerTags.getByRole('textbox', { name: 'Nouvelle étiquette' }).fill('Données requises');
    await peerTags.getByRole('button', { name: 'Ajouter', exact: true }).click();
    const concurrent = ['Synthèse de terrain', 'Données requises'];
    await expect.poll(saved).toEqual(concurrent);
    hold = false;
    sendHeld();
    await expect(page.getByText(/Les étiquettes.*changé/)).toBeVisible();
    await expect(input).toHaveValue('Sujet à vérifier');
    await expect(tags.getByText('Données requises', { exact: true })).toBeVisible();
    await add.click();
    await expect.poll(saved).toEqual([...concurrent, 'Sujet à vérifier']);
    await expect(input).toHaveValue('');
    await page.getByRole('button', { name: 'Annuler (Ctrl+Z)', exact: true }).click();
    await expect.poll(saved).toEqual(concurrent);
    await page.getByRole('button', { name: 'Rétablir (Ctrl+Maj+Z)', exact: true }).click();
    await expect.poll(saved).toEqual([...concurrent, 'Sujet à vérifier']);

    await openBoardSearch(page);
    const query = page.getByRole('searchbox', { name: 'Rechercher un objet', exact: true });
    await query.fill('données REQUISES');
    await expect(page.locator('.outline-list li')).toHaveCount(1);
    await expect(page.locator('.outline-list')).toContainText(first.text);
    await query.fill('');
    await searchChoice(page, 'Étiquettes', 'Données requises').click();
    await expect(page.locator('.outline-list li')).toHaveCount(1);
    await expect(page.locator('.outline-list')).toContainText(first.text);
    const search = await page.request.post('/api/search', { data: { query: 'donnees requises' } });
    expect(await search.json()).toMatchObject({ results: [{ kind: 'object', sourceId: first.id }] });
    await page.getByRole('button', { name: 'Options du tableau', exact: true }).click();
    await showBoardOptionsGroup(page, 'Exporter');
    const [svg] = await Promise.all([
      page.waitForEvent('download'), page.getByRole('button', { name: 'Exporter en SVG', exact: true }).click(),
    ]);
    const markup = await readFile(await svg.path(), 'utf8');
    expect(markup).toContain('>Synthèse de terrain</text>');
    expect(markup).toContain('>+2</text>');
    await share(page, peerEmail, 'viewer');
    await expect(peerTags.getByText('Données requises', { exact: true })).toBeVisible();
    await expect(peerTags.getByRole('button')).toHaveCount(0);
  } finally { await context.close(); }
});
