import { expect, test } from '@playwright/test';
import { accessible, button, canvas, installation, panel } from './ai-installation.mjs';

test.use({ serviceWorkers: 'block', actionTimeout: 10_000 });

const replies = {
  idees: { idees: ['Un parrain', 'Un petit déjeuner', 'Une visite des lieux'] },
  noeuds: { noeuds: [{ n: 1, parent: 0, texte: 'Portes ouvertes' }, { n: 2, parent: 1, texte: 'Accueil' }, { n: 3, parent: 2, texte: 'Badges' }, { n: 4, parent: 1, texte: 'Ateliers' }] },
  formes: { formes: [{ n: 1, texte: 'Demande', forme: 'debut' }, { n: 2, texte: 'Plus de 500 € ?', forme: 'decision' }, { n: 3, texte: 'Validation', forme: 'etape' }], liens: [{ de: 1, vers: 2, texte: '' }, { de: 2, vers: 3, texte: 'Oui' }] },
  colonnes: { colonnes: ['Lieu', 'Prix'], lignes: [['Moulin', '900 €'], ['Phare', '']] },
  branches: { branches: ['Vestiaire', 'Plan du site'] },
};
const answer = body => JSON.stringify(Object.entries(replies).find(([key]) => body.messages[1].content.includes(`{"${key}":`))[1]);
const existing = [{ id: 'n', type: 'sticky', text: 'Déjà là', x: -80, y: -80, w: 160, h: 160 }];
const shot = async (page, name) => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }); };
async function propose(page, choice, prompt) {
  await panel(page).getByRole('radio', { name: choice, exact: true }).click();
  await panel(page).getByRole('textbox', { name: 'Votre demande' }).fill(prompt);
  await button(panel(page), 'Proposer').click();
}
const overlaps = (first, second) => first.x < second.x + second.w && second.x < first.x + first.w && first.y < second.y + second.h && second.y < first.y + first.h;

test('créer des post-it : l’outil en tête de barre, l’avis, la proposition corrigée, une seule annulation', async ({ browser }) => {
  await installation(browser, { answer }, async ({ page, llm, create }) => {
    const board = await create(existing);
    const tools = page.getByRole('toolbar', { name: 'Outils' }).or(page.locator('.board-toolbar')).first();
    const named = await tools.getByRole('button').evaluateAll(all => all.map(item => item.getAttribute('aria-label')));
    expect(named.indexOf('Créer avec l’IA')).toBeGreaterThan(-1);
    expect(named.indexOf('Créer avec l’IA')).toBeLessThan(named.indexOf('Post-it (N)'));
    await button(page, 'Créer avec l’IA').click();
    await expect(panel(page)).toContainText('Assistant maison');
    await expect(panel(page)).toContainText('Le contenu du tableau ne part pas.');
    await expect(button(panel(page), 'Proposer')).toBeDisabled();
    await accessible(page);
    await shot(page, 'ia-creer-1440');
    expect(llm.calls).toHaveLength(0);
    await propose(page, 'Idées en post-it', 'Accueillir une nouvelle personne');
    await panel(page).getByRole('textbox', { name: 'Post-it 1, modifiable' }).fill('Un parrain par équipe');
    await button(panel(page), 'Retirer le post-it 2').click();
    await accessible(page);
    await shot(page, 'ia-idees-1440');
    expect(JSON.stringify(llm.calls)).not.toContain('Déjà là');
    expect(await board.objects()).toHaveLength(1);
    await button(panel(page), 'Poser 2 post-it').click();
    await expect(panel(page)).toHaveCount(0);
    const added = (await board.objects()).filter(({ id }) => id !== 'n');
    expect(added.map(({ id, type, text }) => [id.startsWith('ia-'), type, text])).toEqual(expect.arrayContaining([[true, 'sticky', 'Un parrain par équipe'], [true, 'sticky', 'Une visite des lieux']]));
    expect(added.some(note => overlaps(note, existing[0]))).toBe(false);
    await button(page, 'Annuler (Ctrl+Z)').click();
    await expect.poll(async () => (await board.objects()).map(({ id }) => id)).toEqual(['n']);
    // L’avis lu ne revient pas.
    await button(page, 'Créer avec l’IA').click();
    await expect(panel(page)).not.toContainText('Assistant maison');
  });
});

for (const [choice, types, prompt] of [
  ['Carte mentale', { rect: 4 }, 'Organiser une journée portes ouvertes'], ['Schéma', { ellipse: 1, rect: 2, connector: 2 }, 'Le circuit d’un achat'],
  ['Organigramme', { rect: 3, connector: 2 }, 'Une direction et ses services'], ['Tableau', { table: 1 }, 'Comparer deux lieux'],
]) test(`${choice} : aperçu, pose en objets modifiables, une seule annulation`, async ({ browser }) => {
  await installation(browser, { answer }, async ({ page, create }) => {
    const board = await create(existing);
    await button(page, 'Créer avec l’IA').click();
    await propose(page, choice, prompt);
    if (choice === 'Tableau') await expect(panel(page).getByRole('cell', { name: '900 €' })).toBeVisible();
    else {
      await expect.poll(() => panel(page).getByRole('img', { name: `Aperçu : ${choice}` }).evaluate(image => image.naturalWidth)).toBeGreaterThan(100);
      await button(panel(page), 'Taille réelle').click();
    }
    await accessible(page);
    await shot(page, `ia-${choice}`);
    await button(panel(page), 'Poser sur le tableau').click();
    await expect(panel(page)).toHaveCount(0);
    const added = (await board.objects()).filter(({ id }) => id !== 'n');
    expect(added.every(({ id }) => id.startsWith('ia-'))).toBe(true);
    expect(Object.fromEntries(Object.entries(Object.groupBy(added, ({ type }) => type)).map(([type, all]) => [type, all.length]))).toEqual(types);
    await shot(page, `ia-${choice}-pose`);
    await button(page, 'Annuler (Ctrl+Z)').click();
    await expect.poll(async () => (await board.objects()).length).toBe(1);
  });
});

const placesOf = objects => objects.map(({ id, x, y }) => [id, x, y]).sort();
for (const [place, viewport, aim, moves] of [
  // Au téléphone, la carte s’ouvre cadrée : son premier nœud est à gauche, à mi-hauteur.
  ['au téléphone', { width: 390, height: 844 }, box => [100, (box.height - 60) / 2], false],
  ['entre deux voisines', { width: 1440, height: 900 }, box => [box.width / 2 + 244, box.height / 2 - 40], true],
]) test(`prolonger une branche ${place} : rien ne se recouvre, une seule annulation`, async ({ browser }) => {
  await installation(browser, { answer, viewport }, async ({ page, llm, create }) => {
    const node = (id, text, parent, x, y) => ({ id, type: 'rect', shape: 'rounded-rectangle', text, mindMapParentId: parent, x, y, w: 176, h: 56, fill: '#fff', stroke: '#00807d', strokeWidth: 1.5 });
    const board = await create([node('r', 'Fête', null, -88, -28), node('a', 'Accueil', 'r', 156, -68), node('b', 'Musique', 'r', 156, 12)]);
    const before = await board.objects();
    const box = await canvas(page).boundingBox();
    const [x, y] = aim(box);
    await page.mouse.click(box.x + x, box.y + y);
    await shot(page, 'ia-branche-choix');
    await button(page, 'Demander à l’IA').click();
    await page.getByRole('menuitem', { name: 'Prolonger la branche', exact: true }).click();
    await expect(panel(page)).toContainText('Rien d’autre du tableau ne part.');
    await button(panel(page), 'Envoyer').click();
    await expect(button(panel(page), 'Poser 2 sous-nœuds')).toBeVisible();
    await accessible(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
    await shot(page, `ia-branche-${viewport.width}`);
    expect(llm.calls).toHaveLength(1);
    await button(panel(page), 'Poser 2 sous-nœuds').click();
    await expect.poll(async () => (await board.objects()).length).toBe(5);
    const after = await board.objects();
    const added = after.filter(({ id }) => id.startsWith('ia-'));
    expect(new Set(added.map(({ mindMapParentId }) => mindMapParentId)).size).toBe(1);
    for (const [index, one] of after.entries()) for (const other of after.slice(index + 1)) expect(overlaps(one, other)).toBe(false);
    await shot(page, `ia-branche-pose-${viewport.width}`);
    expect(JSON.stringify(placesOf(after.filter(({ id }) => !id.startsWith('ia-')))) !== JSON.stringify(placesOf(before))).toBe(moves);
    await button(page, 'Annuler (Ctrl+Z)').or(button(page, 'Annuler')).first().click();
    await expect.poll(async () => placesOf(await board.objects())).toEqual(placesOf(before));
  });
});
