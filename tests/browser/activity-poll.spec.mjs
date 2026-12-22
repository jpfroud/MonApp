import { expect, test } from '@playwright/test';
import { parseTableText } from '../../server/table-text.mjs';
import { createBoardByApi, grantByApi, openFacilitation, registerByApi } from './support.mjs';

const button = (container, name) => container.getByRole('button', { name, exact: true });
const activities = page => page.getByRole('region', { name: 'Activités', exact: true });

async function startPoll(panel, question, choices, maximum) {
  await button(panel, 'Créer une activité').click();
  await panel.getByRole('combobox', { name: 'Type d’activité', exact: true }).selectOption('poll');
  await panel.getByRole('textbox', { name: 'Question de l’activité', exact: true }).fill(question);
  for (const [index, choice] of choices.entries()) {
    if (index >= 2) await button(panel, 'Ajouter un choix').click();
    await panel.getByRole('textbox', { name: `Choix ${index + 1}`, exact: true }).fill(choice);
  }
  await panel.getByRole('combobox', { name: 'Choix maximum par réponse', exact: true }).selectOption(String(maximum));
  await button(panel, 'Démarrer l’activité').click();
  await expect(panel.getByText(question, { exact: true })).toBeVisible();
}

async function submit(panel) {
  await button(panel, 'Envoyer ma réponse').click();
  await expect(panel.getByText('Votre réponse a été enregistrée.', { exact: true })).toBeVisible();
}

test('members answer a bounded poll on the board and mobile, then see the anonymous tally and its grid', async ({ page, browser, baseURL }) => {
  const mobile = await browser.newContext({ baseURL, viewport: { width: 360, height: 760 }, hasTouch: true });
  try {
    const reader = await mobile.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Lou Facilitation'), registerByApi(reader, 'Camille Participation')]);
    const boardId = await createBoardByApi(page, 'Sondage pour la prochaine séance');
    await grantByApi(page, boardId, email, 'viewer');
    await page.goto(`/?board=${boardId}`);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    await openFacilitation(page, 'Activités');
    const owner = activities(page);
    const prompt = 'Quels supports utilisons-nous ?';
    await startPoll(owner, prompt, ['Note écrite', 'Vidéo', 'Tableau partagé', 'Appel'], 2);
    await reader.goto(`/?atelier=${boardId}`);
    const companion = activities(reader);
    await expect(companion.getByText(prompt, { exact: true })).toBeVisible();
    const checkbox = label => companion.getByRole('checkbox', { name: label, exact: true });
    await checkbox('Note écrite').check();
    await checkbox('Vidéo').check();
    await expect(checkbox('Tableau partagé')).toBeDisabled();
    await checkbox('Vidéo').uncheck();
    await checkbox('Tableau partagé').check();
    await submit(companion);
    await owner.getByRole('checkbox', { name: 'Tableau partagé', exact: true }).check();
    await submit(owner);
    const results = companion.getByRole('region', { name: 'Résultats de l’activité', exact: true });
    await expect(results).toHaveCount(0);

    await button(owner, 'Clore l’activité').click();
    await expect(results.getByText('2 réponses', { exact: true })).toBeVisible();
    await expect(results.getByText(/^Total des sélections · 3/u)).toBeVisible();
    const row = label => results.getByRole('listitem').filter({ hasText: label });
    await expect(row('Note écrite')).toContainText(/1 · 50\s*%/u);
    await expect(row('Vidéo')).toContainText(/0 · 0\s*%/u);
    await expect(row('Tableau partagé')).toContainText(/2 · 100\s*%/u);
    await expect(row('Appel')).toContainText(/0 · 0\s*%/u);

    await button(owner, 'Ajouter les résultats en grilles').click();
    const committed = page.waitForResponse(response => response.request().method() === 'POST'
      && /^\/api\/boards\/[^/]+\/activities\/[^/]+$/u.test(new URL(response.url()).pathname));
    await button(owner, 'Confirmer l’ajout').click();
    expect((await committed).status()).toBe(201);
    const snapshot = await (await page.request.get(`/api/boards/${boardId}`)).json();
    expect(snapshot.objects).toHaveLength(1);
    expect(parseTableText(snapshot.objects[0].text)).toEqual([
      ['Question', prompt], ['Réponses', '2'], ['Total des sélections', '3'], ['Choix', 'Sélections'],
      ['Note écrite', '1'], ['Vidéo', '0'], ['Tableau partagé', '2'], ['Appel', '0'],
    ]);

    const followUp = 'Quel jour vous convient ?';
    await startPoll(owner, followUp, ['Lundi', 'Jeudi'], 1);
    await expect(companion.getByText(followUp, { exact: true })).toBeVisible();
    const monday = companion.getByRole('radio', { name: 'Lundi', exact: true });
    const thursday = companion.getByRole('radio', { name: 'Jeudi', exact: true });
    await monday.check();
    await thursday.check();
    await expect(monday).not.toBeChecked();
    await submit(companion);
  } finally {
    await mobile.close();
  }
});
