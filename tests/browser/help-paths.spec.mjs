import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { contextCommand, facilitateByApi, grantByApi, openAtStartView, openBoardMenu, openBoardSettings, registerByApi, showBoardOptionsGroup } from './support.mjs';

// Menus et réglages que cite src/help/topics.ts, rôle par rôle. Une commande déplacée ou retirée se corrige ici et dans l’aide.
const size = { width: 1440, height: 900 };
test.use({ viewport: size, reducedMotion: 'reduce' });

const button = (view, name) => view.getByRole('button', { name, exact: true });
const inside = (folder, names) => names.map(name => `${folder} › ${name}`);

/** Dernière commande d’un chemin comme « Animer › Vote › Lancer un vote », ses menus ouverts. */
async function commandAt(view, path) {
  const steps = path.split(' › ');
  const name = steps.pop();
  const [first, folder] = steps;
  const settings = view.getByRole('dialog', { name: 'Réglages du tableau', exact: true });
  if (first === 'Réglages du tableau') {
    if (folder) return button(await openBoardSettings(view, folder), name);
    await openBoardSettings(view, 'Affichage');
    return button(settings.getByRole('navigation'), name);
  }
  if (await settings.isVisible()) await button(settings, 'Fermer').click();
  if (!first) return button(view, name);
  if (first === 'Options du tableau') {
    const panel = folder ? await showBoardOptionsGroup(view, folder) : await openBoardMenu(view);
    return panel.getByRole('button', { name, exact: true }).or(panel.getByRole('switch', { name, exact: true }));
  }
  const menu = view.getByRole('menu', { name: first, exact: true });
  // « Actions de la sélection » et « Actions du tableau » viennent du clic droit : le menu est déjà là.
  if (!first.startsWith('Actions') && !await menu.isVisible()) {
    for (const open of [view.locator('#board-options-panel'), view.getByRole('menu').first()]) while (await open.isVisible()) await view.keyboard.press('Escape');
    await button(view, first).click();
  }
  return contextCommand(menu, name, folder);
}

/** Ce que l’aide annonce et que cette personne ne trouve pas, ou l’inverse. */
async function mismatches(view, { offers = [], hides = [] }) {
  const wrong = [];
  for (const path of offers) if (!await (await commandAt(view, path)).isVisible()) wrong.push(`introuvable : ${path}`);
  for (const path of hides) if (await (await commandAt(view, path)).isVisible()) wrong.push(`présent : ${path}`);
  return wrong;
}

test('the commands named by the help are where it says, for each role', async ({ page, browser, baseURL }) => {
  test.setTimeout(120_000);
  const object = (x, y, w, h, rest) => ({ id: randomUUID(), x, y, w, h, color: '#ffffff', ...rest });
  const objects = [
    object(-300, -300, 280, 220, { type: 'frame', text: 'Départ' }), object(40, -300, 280, 220, { type: 'frame', text: 'Arrivée' }),
    object(-300, 20, 160, 160, { type: 'sticky', text: 'Une idée', color: '#fff1a8' }),
  ];
  await registerByApi(page, 'Pat Propriétaire');
  const { board: { id } } = await (await page.request.post('/api/boards/import', { data: { name: 'Chemins de l’aide', objects } })).json();
  const join = async (name, role) => {
    const view = await browser.newPage({ baseURL, viewport: size, reducedMotion: 'reduce' });
    await grantByApi(page, id, await registerByApi(view, name), role);
    return view;
  };
  const guests = await Promise.all([join('Ana Animatrice', 'editor'), join('Éli Éditeur', 'editor'), join('Com Commentateur', 'commenter'), join('Lio Lecteur', 'viewer')]);
  const [facilitator, editor, commenter, reader] = guests;
  try {
    await facilitateByApi(page, id, facilitator);
    await openAtStartView(page, id);
    await Promise.all(guests.map(async view => {
      await view.goto(`/?board=${id}`);
      await expect(view.locator('#connection-status')).toContainText('En direct');
    }));

    const everyone = [
      'Plan de présentation', 'Présenter', 'Commentaires', 'Personnes', 'Partager',
      ...inside('Options du tableau', ['Rechercher dans le tableau', 'Informations', 'Options', 'Navigation', 'Exporter', 'Discussion du tableau', 'Journal d’activité']),
      'Options du tableau › Informations › Informations du tableau', ...inside('Options du tableau › Options', ['Réglages du tableau', 'Gérer les personnes']),
      ...inside('Réglages du tableau › Affichage', ['Apparence du tableau', 'Afficher la grille', 'Afficher les curseurs', 'Couper les réactions sur mon écran', 'Partager mon curseur']),
      ...inside('Réglages du tableau › Vues et présentation', ['Vue Kanban', 'Chronologie du tableau', 'Table des cartes', 'Ordre de présentation']),
      'Réglages du tableau › Accès et collaboration › Notifications du tableau',
      ...inside('Aide', ['Documentation (nouvel onglet)', 'Raccourcis clavier', 'Vérifier l’accessibilité']),
      ...inside('Mon compte', ['Activité', 'Se déconnecter']),
    ];
    const facilitation = [
      ...inside('Animer', ['Minuteur', 'Mode privé', 'Pointeur laser', 'Outils des participants']),
      ...inside('Animer › Vote', ['Lancer un vote', 'Résultats des votes', 'Question à choix']),
      ...inside('Animer › Verrouillage', ['Verrouiller des objets', 'Déverrouiller des objets']),
    ];
    const conducting = inside('Réglages du tableau › Atelier', ['Groupes d’atelier']);
    const participation = inside('Réglages du tableau › Atelier', ['Activités', 'Résultats des votes', 'Question à choix']);
    const owned = [...inside('Réglages du tableau › Affichage', ['Couverture du tableau', 'Vue de départ']), ...inside('Options du tableau', ['Historique des versions', 'Dupliquer', 'Archiver'])];
    const [guide, leave, undo] = ['Aide › Guide de démarrage', 'Options du tableau › Quitter le tableau', 'Annuler (Ctrl+Z)'];
    expect({
      owner: await mismatches(page, { offers: [...everyone, ...participation, ...facilitation, ...conducting, ...owned, guide, undo], hides: ['Animer › Activités', leave] }),
      facilitator: await mismatches(facilitator, { offers: [...everyone, ...participation, ...facilitation, ...conducting, guide, leave, undo], hides: owned }),
      editor: await mismatches(editor, { offers: [...everyone, ...participation, guide, leave, undo], hides: ['Animer', ...conducting, ...owned] }),
      commenter: await mismatches(commenter, { offers: [...everyone, ...participation, leave], hides: ['Animer', guide, undo, ...owned] }),
      reader: await mismatches(reader, { offers: [...everyone, ...participation, leave], hides: ['Animer', guide, undo, ...owned] }),
    }).toEqual({ owner: [], facilitator: [], editor: [], commenter: [], reader: [] });
  } finally { await Promise.all(guests.map(view => view.close())); }
});

test('the right click offers what the help says, on an object, on several and on the empty board', async ({ page, browser, baseURL }) => {
  const note = (x, text) => ({ id: randomUUID(), type: 'sticky', text, x, y: -80, w: 160, h: 160, color: '#fff1a8' });
  await registerByApi(page, 'Pat Propriétaire');
  const { board: { id } } = await (await page.request.post('/api/boards/import', { data: { name: 'Clic droit de l’aide', objects: [note(-260, 'Une idée'), note(100, 'Une autre')] } })).json();
  const editor = await browser.newPage({ baseURL, viewport: size, reducedMotion: 'reduce' });
  try {
    await grantByApi(page, id, await registerByApi(editor, 'Éli Éditeur'), 'editor');
    await openAtStartView(page, id);
    await editor.goto(`/?board=${id}`);
    await expect(editor.locator('#connection-status')).toContainText('En direct');
    const [selection, ground] = ['Actions de la sélection', 'Actions du tableau'];
    const one = [
      ...inside(selection, ['Copier le lien', 'Passer au croquis', 'Supprimer']), `${selection} › Informations › Propriétés`, `${selection} › Ajouter du contenu › Lien associé`,
      ...inside(`${selection} › Organiser`, ['Mettre au premier plan', 'Mettre à l’arrière-plan']), ...inside(`${selection} › Télécharger`, ['Image PNG', 'Image SVG']),
      `${selection} › Ajouter à › Bibliothèque de contenu`,
    ];
    const [plan, zone] = inside(`${selection} › Ajouter à`, ['Plan de présentation', 'Zone']);
    const empty = [...inside(`${ground} › Ajouter du contenu`, ['Ajouter un post-it', 'Ajouter un titre', 'Ajouter une zone']), `${ground} › Importer › Fichier CSV`,
      ...inside(ground, ['Annuler', 'Afficher la grille', 'Aligner sur la grille'])];
    const lock = `${ground} › Verrouiller des objets…`;
    for (const [view, role, back] of [[page, { offers: [...one, plan, zone] }, { offers: [...empty, lock] }], [editor, { offers: [...one, zone], hides: [plan] }, { offers: empty, hides: [lock] }]]) {
      const canvas = view.getByTestId('board-canvas');
      // La vue de départ place le point 0, 0 du tableau au milieu de l’écran.
      const rightClick = (x, y) => canvas.click({ button: 'right', position: { x: size.width / 2 + x, y: size.height / 2 + y } });
      await rightClick(-180, 0);
      expect(await mismatches(view, role)).toEqual([]);
      await view.keyboard.press('Escape');
      await canvas.press('Control+a');
      await canvas.press('Shift+F10');
      expect(await mismatches(view, { offers: [zone] })).toEqual([]);
      await view.keyboard.press('Escape');
      await canvas.press('Escape');
      await rightClick(0, 200);
      expect(await mismatches(view, back)).toEqual([]);
    }
  } finally { await editor.close(); }
});
