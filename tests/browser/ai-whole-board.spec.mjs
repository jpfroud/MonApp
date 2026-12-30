import { expect, test } from '@playwright/test';
import { contentsOf } from '../product/fake-llm.mjs';
import { accessible, ask, button, installation, panel, texts } from './ai-installation.mjs';

test.use({ serviceWorkers: 'block', actionTimeout: 10_000 });

const report = { synthese: [{ texte: 'Le prix freine', n: [1, 2] }, { texte: 'Sans source' }], decisions: [], actions: [{ texte: 'Appeler le transporteur', n: [4] }] };
const shot = async (page, name) => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }); };
async function open(page, choice) {
  if (page.viewportSize().width < 600) await button(page, 'Plus d’outils').click();
  await button(page, 'Assistant IA').click();
  await panel(page).getByRole('radio', { name: choice, exact: true }).click();
}

for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
  test(`compte rendu à ${viewport.width} px : avis, votes exacts, relecture, pose et une seule annulation`, async ({ browser }) => {
    await installation(browser, { viewport, answer: () => JSON.stringify(report) }, async ({ page, llm, user, create }) => {
      const board = await create();
      const id = crypto.randomUUID();
      const vote = async data => expect((await page.request.post(`/api/boards/${board.board.id}/voting`, { headers: { 'X-Canevif-Account': user.id }, data })).ok()).toBe(true);
      await vote({ action: 'start', id, name: 'Priorités', votes: 3, closers: 'editors', kinds: ['sticky'], objectIds: null });
      await vote({ action: 'vote', id, expectedVersion: 0, votes: ['n0', 'n0', 'n3'] });
      await vote({ action: 'close', id });
      await page.reload();
      await expect(page.locator('#connection-status')).toContainText('En direct');
      await open(page, 'Compte rendu');
      await expect(panel(page)).toContainText('Le texte de tout le tableau va partir vers l’IA « Assistant maison »');
      await expect(panel(page)).toContainText('le nom et les totaux des trois derniers votes terminés');
      await accessible(page);
      await shot(page, `ia-rapport-avis-${viewport.width}`);
      expect(llm.calls).toHaveLength(0);
      await button(panel(page), 'Faire le compte rendu').click();
      const part = name => panel(page).getByRole('textbox', { name: `${name}, modifiable` });
      await expect(part('Synthèse')).toHaveValue('• Le prix freine\n• Sans source');
      await expect(part('Décisions')).toHaveValue('');
      await expect(part('Votes')).toHaveValue('Priorités\n• Prix trop haut : 2 voix\n• Livraison en retard : 1 voix');
      await expect(panel(page)).toContainText('Un point ne cite aucun objet : à vérifier de près.');
      await part('Actions').fill('• Appeler le transporteur lundi');
      if (viewport.width < 600) {
        // Montrer un objet ferme le volet : la relecture se retrouve en le rouvrant.
        await panel(page).getByText('1 objet cité', { exact: true }).click();
        await button(panel(page), 'Montrer « Livraison en retard » sur le tableau').click();
        await expect(panel(page)).toHaveCount(0);
        await button(page, 'Plus d’outils').click();
        await button(page, 'Assistant IA').click();
        await expect(part('Actions')).toHaveValue('• Appeler le transporteur lundi');
        expect(llm.calls).toHaveLength(1);
      }
      await accessible(page);
      await shot(page, `ia-rapport-${viewport.width}`);
      expect(await board.objects()).toHaveLength(texts.length);
      await button(panel(page), 'Poser sur le tableau').click();
      await expect(panel(page)).toHaveCount(0);
      const added = (await board.objects()).filter(object => object.id.startsWith('ia-'));
      const zone = added.find(({ type }) => type === 'frame');
      expect(zone.text).toBe('Compte rendu');
      expect(added.filter(({ frameParentId }) => frameParentId === zone.id).map(({ text }) => text).sort()).toEqual(['Actions', 'Synthèse', 'Votes', '• Appeler le transporteur lundi', '• Le prix freine\n• Sans source', 'Priorités\n• Prix trop haut : 2 voix\n• Livraison en retard : 1 voix'].sort());
      await shot(page, `ia-rapport-pose-${viewport.width}`);
      await button(page, 'Annuler (Ctrl+Z)').or(button(page, 'Annuler')).first().click();
      await expect.poll(async () => (await board.objects()).length).toBe(texts.length);
    });
  });

  test(`questions à ${viewport.width} px : la réponse renvoie aux objets cités, et deux questions se suivent`, async ({ browser }) => {
    await installation(browser, { viewport, answer: () => 'Le prix freine [1].\n- La livraison tarde [4]' }, async ({ page, llm, create }) => {
      const board = await create();
      await open(page, 'Question');
      const field = panel(page).getByRole('textbox', { name: 'Votre question' });
      await field.fill('Qu’est-ce qui bloque ?');
      await field.press('Enter');
      const cite = panel(page).getByRole('button', { name: '2, montrer « Livraison en retard » sur le tableau' });
      await expect(cite).toBeVisible();
      await expect(panel(page)).not.toContainText('[4]');
      await expect(panel(page)).not.toContainText('va partir vers');
      expect(llm.calls[0].body.messages[1].content).toContain('Qu’est-ce qui bloque ?');
      await accessible(page);
      await shot(page, `ia-question-${viewport.width}`);
      await panel(page).getByRole('textbox', { name: 'Autre question' }).fill('Et ensuite ?');
      await button(panel(page), 'Demander').click();
      await expect(panel(page).getByRole('list', { name: 'Questions et réponses' }).locator('> li')).toHaveCount(2);
      expect(JSON.stringify(llm.calls[1].body)).not.toContain('bloque');
      await cite.first().click();
      await expect(page.locator('.selection-toolbar, [data-testid="selection-toolbar"]').or(button(page, 'Demander à l’IA')).first()).toBeVisible();
      await shot(page, `ia-question-montre-${viewport.width}`);
      if (viewport.width < 600) {
        await expect(panel(page)).toHaveCount(0);
        await button(page, 'Plus d’outils').click();
        await button(page, 'Assistant IA').click();
      }
      await expect(panel(page).getByRole('list', { name: 'Questions et réponses' }).locator('> li')).toHaveCount(2);
      expect(await board.objects()).toHaveLength(texts.length);
    });
  });
}

test('grand tableau : l’avancement se voit, et le volet dit ce qui n’a pas été lu', async ({ browser }) => {
  let release;
  const held = new Promise(resolve => { release = resolve; });
  let calls = 0;
  const answer = async body => {
    calls += 1;
    if (calls === 2) await held;
    return body.messages[1].content.includes('sont une partie d') ? `- Relevé [${contentsOf(body)[0].n}]` : JSON.stringify(report);
  };
  await installation(browser, { answer, env: { CANEVIF_AI_CONTEXT_TOKENS: '4096', CANEVIF_AI_OUTPUT_TOKENS: '512' } }, async ({ page, create }) => {
    await create(Array.from({ length: 300 }, (_, index) => ({ id: `n${index}`, type: 'sticky', text: `Idée ${index} ${'mot '.repeat(60)}`, x: index % 20 * 200, y: Math.floor(index / 20) * 240, w: 160, h: 160 })));
    await open(page, 'Compte rendu');
    await button(panel(page), 'Faire le compte rendu').click();
    await expect(panel(page).getByRole('status')).toContainText('partie 2 sur 8');
    await shot(page, 'ia-rapport-avance-1440');
    release();
    await expect(panel(page)).toContainText(/\d+ objets lus sur 300\. Les \d+ autres n’ont pas été lus : le tableau est trop grand pour cette IA\./u);
    await shot(page, 'ia-rapport-partiel-1440');
  });
});

test('au téléphone, la proposition sur une sélection se retrouve après avoir montré un objet', async ({ browser }) => {
  const answer = body => JSON.stringify(body.messages[1].content.includes('"groupes"') || body.messages[0].content.includes('groupes')
    ? { groupes: [{ titre: 'Prix', n: [1, 2, 3] }, { titre: 'Livraison', n: [4, 5] }] } : { textes: contentsOf(body).map(({ n, texte }) => ({ n, texte: `${texte} !` })) });
  await installation(browser, { viewport: { width: 390, height: 844 }, answer }, async ({ page, llm, create }) => {
    const board = await create();
    const reopen = async () => {
      await expect(panel(page)).toHaveCount(0);
      await button(page, 'Plus d’outils').click();
      await button(page, 'Assistant IA').click();
    };
    await ask(page, 'Regrouper par thème');
    await button(panel(page), 'Envoyer').click();
    const title = panel(page).getByRole('textbox', { name: 'Titre du groupe 1' });
    await title.fill('Tarifs');
    const calls = llm.calls.length;
    await panel(page).getByText('3 post-it', { exact: true }).click();
    await button(panel(page), 'Montrer « Prix flou » sur le tableau').click();
    await reopen();
    await expect(title).toHaveValue('Tarifs');
    await shot(page, 'ia-proposition-retrouvee-390');
    await button(panel(page), 'Ne rien poser').click();

    await ask(page, 'Raccourcir');
    const first = panel(page).getByRole('textbox', { name: 'Nouveau texte 1, modifiable' });
    await first.fill('Prix élevé');
    await panel(page).getByRole('checkbox', { name: 'Remplacer le texte 2' }).uncheck();
    await button(panel(page), 'Montrer l’objet 1 sur le tableau').click();
    await reopen();
    await expect(first).toHaveValue('Prix élevé');
    await expect(panel(page).getByRole('checkbox', { name: 'Remplacer le texte 2' })).not.toBeChecked();
    // Une correction faite après la réouverture se garde aussi, même fermée par la croix.
    await first.fill('Prix trop élevé');
    await panel(page).getByRole('button', { name: /^Fermer/u }).first().click();
    await reopen();
    await expect(first).toHaveValue('Prix trop élevé');
    await first.fill('Prix élevé');
    expect(llm.calls.length).toBe(calls + 1);
    await button(panel(page), 'Remplacer 4 textes').click();
    await expect.poll(async () => (await board.objects()).map(({ text }) => text)).toEqual(expect.arrayContaining(['Prix élevé', 'Prix flou', 'Livraison en retard !']));

    // Posée ou écartée, la proposition ne revient plus.
    await reopen();
    await expect(panel(page).getByRole('radio', { name: 'Compte rendu', exact: true })).toBeVisible();
  });
});
