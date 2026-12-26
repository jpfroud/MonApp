import { expect, test } from '@playwright/test';
import { planBoard } from './planned-board.mjs';
import { enterVisit, newId, phoneContext, visitorBoard, visitorCertificates } from './visitor-board.mjs';

test.use({ actionTimeout: 10_000, trace: 'off', screenshot: 'off' });
test.skip(!visitorCertificates, 'Requires the short-lived loopback HTTPS fixture certificates.');

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const panelOf = page => page.getByRole('complementary', { name: 'Rechercher', exact: true });
const note = (text, x, extra) => ({ id: newId(), type: 'sticky', text, x, y: 0, w: 140, h: 140, ...extra });
/** Objet choisi, lu dans la liste des résultats. */
const chosen = panel => panel.locator('.outline-list .is-selected strong');

test('un visiteur cherche au clavier dans ce qu’il voit, sans rien demander au serveur ni trouver une étape masquée', async ({ browser }) => {
  const objects = [note('Budget 2027', -300), note('Budget caché', 0), note('Planning', 300), note('budget réservé', 600, { locked: true })];
  const board = await visitorBoard(browser, { objects });
  try {
    const plan = await planBoard(board.owner, board.boardId, [objects[1]]);
    await plan.cover('hide', objects[1]);
    const { address } = await board.link();
    const guest = await board.open();
    await enterVisit(guest, address, { name: 'Ana' });
    await expect(guest.getByText('En direct', { exact: true })).toBeAttached();
    await expect(guest.getByRole('img', { name: 'Étape masquée', exact: true })).toHaveCount(1);
    const asked = [];
    guest.on('request', request => asked.push(`${request.method()} ${request.url()} ${request.postData() ?? ''}`));

    await guest.getByTestId('board-canvas').press('ControlOrMeta+f');
    const panel = panelOf(guest);
    const field = panel.getByRole('searchbox', { name: 'Rechercher un objet', exact: true });
    await expect(field).toBeFocused();
    await field.fill('budget');
    await expect(panel.locator('.outline-list li')).toHaveCount(2);
    await expect(panel).not.toContainText('caché');
    // Ni auteurs ni remplacement : ils demandent un compte.
    await expect(panel.getByText('Dernière modification par', { exact: true })).toHaveCount(0);
    await expect(button(panel, 'Remplacer du texte')).toHaveCount(0);
    await guest.screenshot({ path: test.info().outputPath('recherche-visiteur.png') });

    await field.press('Enter');
    await expect(chosen(panel)).toHaveText('Budget 2027');
    await field.press('Enter');
    await expect(chosen(panel)).toHaveText('budget réservé');
    await field.press('Shift+Enter');
    await expect(chosen(panel)).toHaveText('Budget 2027');
    await button(panel, 'Tout sélectionner').click();
    await expect(chosen(panel)).toHaveText(['Budget 2027', 'budget réservé']);
    expect(asked.filter(request => /budget/iu.test(request))).toEqual([]);

    // Un seul volet à la fois, et Échap rend le clavier au tableau.
    await button(guest, 'Personnes').click();
    await expect(panel).toHaveCount(0);
    await guest.getByTestId('board-canvas').press('ControlOrMeta+f');
    await expect(guest.getByRole('complementary', { name: 'Personnes', exact: true })).toHaveCount(0);
    await expect(field).toHaveValue('budget');
    await field.press('Escape');
    await field.press('Escape');
    await expect(panel).toHaveCount(0);
    await expect(guest.getByTestId('board-canvas')).toBeFocused();
  } finally { await board.close(); }
});

test('au téléphone, en lecture seule, un visiteur cherche par le menu et retrouve l’objet au milieu de l’écran', async ({ browser }) => {
  const far = note('Décision finale', 4000);
  const board = await visitorBoard(browser, { objects: [note('Accueil', -70), far] });
  try {
    const { address } = await board.link({ role: 'read' });
    const guest = await board.open({ ...phoneContext, isMobile: false });
    await enterVisit(guest, address);
    await button(guest, 'Options du tableau').tap();
    await guest.getByRole('menuitem', { name: /^Rechercher dans le tableau/u }).or(button(guest, 'Rechercher dans le tableau')).first().tap();
    const panel = panelOf(guest);
    await panel.getByRole('searchbox', { name: 'Rechercher un objet', exact: true }).fill('decision');
    await expect(panel.locator('.outline-list li')).toHaveCount(1);
    await guest.screenshot({ path: test.info().outputPath('recherche-telephone.png') });
    await panel.locator('.outline-list li button').first().tap();
    await expect(panel).toHaveCount(0);
    await expect.poll(() => guest.getByTestId('board-canvas').evaluate(canvas => {
      const [r, g, b] = canvas.getContext('2d').getImageData(canvas.width / 2, canvas.height * .56, 1, 1).data;
      return r - b > 40 && g > 150;
    })).toBe(true);
  } finally { await board.close(); }
});
