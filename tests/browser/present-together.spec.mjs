import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { plannedBoard } from './planned-board.mjs';
import { grantByApi, presentTogether, registerByApi } from './support.mjs';

const button = (page, name) => page.getByRole('button', { name, exact: true });
const bar = page => page.getByRole('region', { name: 'Commandes de présentation', exact: true });
const step = page => bar(page).getByRole('combobox', { name: 'Étape présentée', exact: true });
const shown = (page, name) => expect(step(page).locator('option:checked')).toHaveText(name);
const follow = page => button(page, 'Faire suivre');

for (const [size, viewport] of [['grand écran', { width: 1440, height: 900 }], ['téléphone', { width: 390, height: 844 }]]) {
  test(`à trois, tout le monde suit les étapes du plan, sur ${size}`, async ({ page: host, browser, baseURL }, testInfo) => {
    await host.setViewportSize(viewport);
    const context = () => browser.newContext({ baseURL, viewport, reducedMotion: 'reduce', serviceWorkers: 'block' });
    const contexts = await Promise.all([context(), context()]);
    try {
      const [editor, reader] = await Promise.all(contexts.map(item => item.newPage()));
      const [, editorEmail, readerEmail] = await Promise.all([registerByApi(host, 'Lou Animation'), registerByApi(editor, 'Ari Équipe'), registerByApi(reader, 'Zoé Lecture')]);
      const object = (type, text, x) => ({ id: randomUUID(), type, text, x, y: 0, w: 320, h: 220 });
      const [opening, secret, closing] = [object('frame', 'Ouverture', 0), object('sticky', 'Le nom du lauréat', 500), object('frame', 'Bilan', 1000)];
      // Le plan ne suit pas l’ordre des zones : le bilan vient d’abord.
      const board = await plannedBoard(host, [opening, secret, closing], [closing, secret, opening]);
      await board.instruct(closing, 'Relisez vos notes.');
      await board.cover('hide', secret);
      await Promise.all([grantByApi(host, board.id, editorEmail, 'editor'), grantByApi(host, board.id, readerEmail, 'viewer')]);
      await Promise.all([host, editor, reader].map(async view => {
        await view.goto(`/?board=${board.id}`);
        await expect(view.locator('#connection-status')).toContainText('En direct');
      }));

      await presentTogether(host);
      await shown(host, 'Bilan');
      for (const view of [editor, reader]) {
        await button(view, 'Rejoindre la présentation').click();
        await shown(view, 'Bilan');
        await expect(step(view)).toBeDisabled();
        await expect(view.getByText('Relisez vos notes.', { exact: true })).toBeVisible();
      }
      await expect(follow(reader)).toHaveCount(0);

      // Au clavier, comme pour sa propre présentation. L’étape masquée reste masquée, jusque dans son nom.
      await bar(host).press('ArrowRight');
      for (const view of [host, editor, reader]) {
        await shown(view, 'Étape masquée');
        await expect(view.getByRole('img', { name: 'Étape masquée', exact: true })).toBeVisible();
        await expect(view.getByText('Le nom du lauréat')).toHaveCount(0);
      }
      if (testInfo.project.name === 'chromium') await reader.screenshot({ path: testInfo.outputPath('etape-masquee.png') });

      // Le plan ouvert pendant la présentation conduit tout le monde.
      if (viewport.width > 840) {
        await button(host, 'Plan de présentation').click();
        await host.getByRole('list', { name: /du plan de présentation$/u }).getByRole('button', { name: /^Présenter Ouverture/u }).click();
        for (const view of [host, editor, reader]) await shown(view, 'Ouverture');
        await button(host, 'Fermer le volet').click();
      } else {
        await bar(host).press('End');
        for (const view of [host, editor, reader]) await shown(view, 'Ouverture');
      }
      if (testInfo.project.name === 'chromium') await host.screenshot({ path: testInfo.outputPath('barre.png') });

      // Ne plus faire suivre : la présentation continue pour soi, à la même étape.
      await follow(host).click();
      for (const view of [editor, reader]) await expect(bar(view)).toHaveCount(0);
      await shown(host, 'Ouverture');
      await expect(follow(host)).toHaveAttribute('aria-pressed', 'false');
      await bar(host).press('ArrowLeft');
      await shown(host, 'Étape masquée');

      // Faire suivre reprend à l’étape affichée, et Terminer arrête tout le monde.
      await follow(host).click();
      await button(editor, 'Rejoindre la présentation').click();
      await shown(editor, 'Étape masquée');
      await button(host, 'Terminer la présentation').click();
      for (const view of [host, editor]) await expect(bar(view)).toHaveCount(0);
      await expect(button(reader, 'Rejoindre la présentation')).toHaveCount(0);
    } finally { await Promise.all(contexts.map(item => item.close())); }
  });
}
