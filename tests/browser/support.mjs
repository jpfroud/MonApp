import { randomUUID } from 'node:crypto';
import { expect } from '@playwright/test';

/** Nom exact, sous tous les moteurs. Avant Playwright 1.66, WebKit pour Linux y remplaçait les espaces par des soulignés. */
export const expectedDownloadFilename = filename => filename;

export async function register(page, name, entry = '/', landing = '#create-board') {
  const email = `${randomUUID()}@example.test`;
  await page.goto(entry);
  await page.getByRole('button', { name: 'Créer un compte', exact: true }).click();
  await page.getByLabel('Nom', { exact: true }).fill(name);
  await page.getByLabel('Adresse e-mail').fill(email);
  await page.getByLabel('Mot de passe', { exact: false }).fill(`Qa-${randomUUID()}`);
  await page.getByRole('button', { name: 'Créer mon compte' }).click();
  await expect(page.locator(landing)).toBeVisible();
  return email;
}

export async function registerByApi(page, name, password = `Qa-${randomUUID()}`) {
  const email = `${randomUUID()}@example.test`;
  const response = await page.request.post('/api/auth/register', { data: { name, email, password } });
  expect(response.status()).toBe(201);
  return email;
}

export async function registerByApiWithLegacyCanvasLayout(page, name) {
  const email = await registerByApi(page, name);
  return email;
}

export async function registerWithLegacyCanvasLayout(page, name, entry = '/', landing = '#create-board') {
  const email = await register(page, name, entry, landing);
  return email;
}

export async function grantByApi(page, boardId, email, role) {
  const response = await page.request.post(`/api/boards/${boardId}/share`, { data: { email, role } });
  expect(response.ok()).toBe(true);
}

/** Le propriétaire fait de cette personne une animatrice ; `facilitator` à faux lui retire le rôle. */
export async function facilitateByApi(owner, boardId, person, facilitator = true) {
  const account = async view => (await (await view.request.get('/api/auth/me')).json()).user.id;
  const [from, to] = await Promise.all([account(owner), account(person)]);
  const response = await owner.request.put(`/api/boards/${boardId}/facilitators/${to}`, { headers: { 'X-Canevif-Account': from }, data: { facilitator } });
  expect(response.status()).toBe(200);
}

export async function createBoardByApi(page, name) {
  const response = await page.request.post('/api/boards', { data: { name } });
  expect(response.status()).toBe(201);
  return (await response.json()).board.id;
}

export async function replaceThroughMember(page, boardId, object) {
  return page.evaluate(async ({ boardId, object }) => {
    const url = new URL(`/api/boards/${boardId}/live`, location.href);
    url.protocol = 'wss:';
    const socket = new WebSocket(url);
    const remove = { id: crypto.randomUUID(), kind: 'delete', objectId: object.id };
    const insert = { id: crypto.randomUUID(), kind: 'create', object };
    try {
      return await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('Member replacement timed out')), 5000);
        const finish = (error, revision) => {
          clearTimeout(timer);
          if (error) reject(error);
          else resolve(revision);
        };
        let draftScope;
        const send = op => socket.send(JSON.stringify({ type: 'op', draftScope, op }));
        socket.addEventListener('error', () => finish(new Error('Member connection interrupted')), { once: true });
        socket.addEventListener('message', ({ data }) => {
          const entry = JSON.parse(data);
          if (entry.type === 'snapshot') { draftScope = entry.draftScope; send(remove); return; }
          if (entry.type === 'error' && [remove.id, insert.id].includes(entry.opId)) {
            finish(new Error(`Member replacement refused: ${entry.code}`));
            return;
          }
          const operations = entry.type === 'ops' ? entry.operations : entry.type === 'op' ? [entry] : [];
          for (const { op, revision } of operations) {
            if (op.id === remove.id) send(insert);
            if (op.id === insert.id) finish(undefined, revision);
          }
        });
      });
    } finally { socket.close(); }
  }, { boardId, object });
}

async function activate(target, input = 'click') {
  if (input === 'keyboard') await target.press('Enter');
  else if (input === 'touch') await target.tap();
  else await target.click();
}

export async function openBoardMenu(view, input = 'click') {
  const panel = view.locator('#board-options-panel');
  if (!await panel.isVisible()) await activate(view.getByRole('button', { name: 'Options du tableau', exact: true }), input);
  await expect(panel).toBeVisible();
  return panel;
}

// Volet de recherche, l’ancien « Plan du tableau ». Il ne s’ouvre plus tout seul.
export async function openBoardSearch(view, input = 'click') {
  const search = view.getByRole('complementary', { name: 'Rechercher', exact: true });
  if (!await search.isVisible()) {
    await activate((await openBoardMenu(view, input)).getByRole('button', { name: 'Rechercher dans le tableau', exact: true }), input);
  }
  await expect(search).toBeVisible();
  return search;
}

/** Famille de filtres de la recherche : « Type », « Couleur », « Étiquettes » ou « Dernière modification par ». */
export const searchFamily = (search, name) => search.getByRole('group', { name, exact: true });

/** Un choix de cette famille. Son nom finit par son nombre d’objets : « Post-it, 14 objets ». */
export function searchChoice(search, family, label) {
  const name = label.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
  return searchFamily(search, family).getByRole('button', { name: new RegExp(`^${name}, \\d[\\d\\s]*objets?$`, 'u') });
}

export async function openCommandPalette(view) {
  const palette = view.getByRole('dialog', { name: 'Actions', exact: true });
  const actions = view.getByRole('button', { name: 'Actions (Ctrl+/)', exact: true });
  const more = view.getByRole('button', { name: /^Plus de commandes/u });
  await expect(actions.or(more).first()).toBeVisible();
  if (await actions.isVisible()) await actions.click();
  else {
    // Fenêtre étroite : la palette se trouve dans l’aide.
    await more.click();
    const menu = view.getByRole('menu', { name: 'Plus de commandes', exact: true });
    await (await contextCommand(menu, 'Trouver une action', 'Aide')).click();
  }
  await expect(palette).toBeVisible();
  return palette;
}

export async function choosePaletteCommand(view, name) {
  await (await openCommandPalette(view)).getByRole('button', { name, exact: true }).click();
}

const contextFolders = {
  'Informations': ['Auteur et modifications', 'Auteur et dimensions', 'Activité de l’objet', 'Commentaires des invités', 'Réactions du post-it',
    'Afficher le dernier éditeur', 'Masquer le dernier éditeur', 'Annoncer la sélection', 'Propriétés'],
  'Ajouter du contenu': ['Ajouter un post-it', 'Ajouter un titre', 'Ajouter une zone', 'Ajouter une zone en grille', 'Ajouter un commentaire', 'Lien associé', 'Modifier le lien associé', 'Ouvrir le lien associé', 'Étiquettes'],
  'Organiser': ['Mettre au premier plan', 'Avancer d’un niveau', 'Reculer d’un niveau', 'Mettre à l’arrière-plan', 'Grouper', 'Dissocier',
    'Rotation de la forme', 'Rotation du post-it', 'Rotation du texte', 'Rotation de l’image', 'Rotation du trait', 'Rotation de la sélection', 'Raccorder une extrémité', 'Entrer dans la zone', 'Entrer dans le groupe', 'Sortir du conteneur', 'Zoomer sur la sélection'],
  'Copier': ['Copier', 'Couper', 'Copier le texte', 'Coller ici', 'Coller comme image', 'Copier le style', 'Appliquer le style', 'Dupliquer la zone sans son contenu'],
  'Télécharger': ['Image PNG', 'Image SVG', 'Post-it en CSV'],
  'Ajouter à': ['Zone', 'Plan de présentation', 'Bibliothèque de contenu'],
  'Verrouiller': ['Seuls les animateurs peuvent déverrouiller', 'Tout membre peut déverrouiller'],
};
const contextFolder = name => Object.keys(contextFolders).find(folder => contextFolders[folder].includes(name));

/**
 * Commande du menu contextuel, sous-menu ouvert. Sert aussi à prouver une absence : le sous-menu est ouvert
 * avant de compter, et s’il n’existe pas la commande est cherchée dans tout le menu, qui doit être affiché.
 */
export async function contextCommand(menu, name, folder = contextFolder(name)) {
  await expect(menu).toBeVisible();
  const command = scope => scope.locator('button[role^="menuitem"]').and(scope.getByLabel(name, { exact: true }));
  if (!folder) return command(menu);
  // Une commande peut être directe dans un menu et rangée dans un autre.
  const direct = command(menu).and(menu.locator('button:not([aria-haspopup])'));
  if (await direct.count()) return direct;
  const entry = menu.locator('button[aria-haspopup="menu"]').and(menu.getByLabel(folder, { exact: true }));
  const submenu = menu.getByRole('menu', { name: folder, exact: true });
  if (!await entry.count()) return command(menu);
  if (!await submenu.isVisible()) {
    // Un pointeur resté sur une autre entrée ouvrirait son sous-menu à la place.
    await menu.page().mouse.move(0, 0);
    await entry.press('ArrowRight');
    await expect(submenu).toBeVisible();
  }
  return command(submenu);
}

export async function chooseContextCommand(menu, name, folder) {
  await (await contextCommand(menu, name, folder)).click();
}

/** Commande du menu ouvert sur une cellule : directe, ou rangée dans « Ligne », « Colonne » ou « Tableau ». */
export async function chooseCellCommand(page, name) {
  const folder = /ligne/iu.test(name) ? 'Ligne' : /colonne/iu.test(name) ? 'Colonne' : 'Tableau';
  const menu = page.getByRole('menu', { name: 'Actions de la sélection', exact: true });
  await expect(menu).toBeVisible();
  const direct = menu.getByRole('menuitem', { name, exact: true });
  if (!await direct.count()) {
    // Un pointeur resté sur une autre entrée ouvrirait son sous-menu à la place.
    await page.mouse.move(0, 0);
    await menu.getByRole('menuitem', { name: folder, exact: true }).press('ArrowRight');
  }
  await direct.click();
}

/** Commande du menu ⋮ du premier message de cette portée : une carte, un fil du volet ou un message. */
export async function commentOption(scope, name) {
  const menu = scope.page().getByRole('menu', { name: 'Options du commentaire', exact: true });
  if (!await menu.isVisible()) await scope.getByRole('button', { name: 'Options du commentaire', exact: true }).first().click();
  await expect(menu).toBeVisible();
  return menu.getByRole('menuitem', { name, exact: true });
}

/** Sélectionne un objet depuis la recherche. Un résultat n’ouvre plus les propriétés : les demander si le parcours les lit. */
export async function selectFromSearch(view, name, { properties = false, input = 'click' } = {}) {
  const search = await openBoardSearch(view, input);
  await activate(search.locator('.outline-list').getByRole('button', { name }), input);
  if (properties) return showObjectProperties(view);
}

/** Réglage du menu « Animer » : Minuteur, Mode privé, Vote, Activités, Outils des participants, Verrouiller des objets… */
/** Dans les réglages, rubrique « Atelier », pour tout le monde. */
const workshopEntries = ['Activités', 'Groupes d’atelier', 'Enregistrer l’écran'];

export async function openFacilitation(view, section) {
  // Qui lance la manche reçoit la même explication que les autres, et la valide ici aussitôt.
  if (section === 'Mode privé') await view.evaluate(readPrivateIntro);
  if (workshopEntries.includes(section)) {
    await (await showBoardOptionsGroup(view, 'Atelier')).getByRole('button', { name: section, exact: true }).click();
    return;
  }
  const locking = /des objets$/u.test(section);
  const facilitate = view.getByRole('button', { name: 'Animer', exact: true });
  if (await facilitate.isVisible()) {
    await facilitate.click();
    const menu = view.getByRole('menu', { name: 'Animer', exact: true });
    if (locking) await chooseContextCommand(menu, section, 'Verrouillage');
    else await menu.getByRole('menuitem', { name: section, exact: true }).click();
  } else {
    await view.getByRole('button', { name: /^Plus de commandes/u }).click();
    const menu = view.getByRole('menu', { name: 'Plus de commandes', exact: true });
    if (locking) await (await contextCommand(menu, 'Verrouillage', 'Animer')).press('ArrowRight');
    if (locking) await view.getByRole('menuitem', { name: section, exact: true }).click();
    else await chooseContextCommand(menu, section, 'Animer');
  }
}

/** Présente, puis fait suivre les personnes présentes : tout se passe dans la barre de présentation. */
export async function presentTogether(view) {
  const present = view.getByRole('button', { name: 'Présenter', exact: true });
  if (await present.isVisible()) await present.click();
  else {
    await view.getByRole('button', { name: /^Plus de commandes/u }).click();
    await view.getByRole('menuitem', { name: 'Présenter', exact: true }).click();
  }
  const follow = view.getByRole('button', { name: 'Faire suivre', exact: true });
  await follow.click();
  await expect(follow).toHaveAttribute('aria-pressed', 'true');
}

/** Entrée « Atelier » du menu du titre : ce que garde une personne qui n’anime pas, et qui n’a pas le menu « Animer ». */
export async function openWorkshopEntry(view, name) {
  await expect(view.getByRole('button', { name: 'Animer', exact: true })).toHaveCount(0);
  await (await showBoardOptionsGroup(view, 'Atelier')).getByRole('button', { name, exact: true }).click();
}

/** Restreint « Verrouiller des objets » ou « Déverrouiller des objets » à ces types. */
export async function chooseLockTypes(card, names) {
  await card.getByRole('radio', { name: 'Seulement certains types', exact: true }).check();
  for (const name of names) await card.getByRole('checkbox', { name, exact: true }).check();
}

export async function setTimerDuration(card, seconds) {
  await card.getByRole('textbox', { name: 'Minutes', exact: true }).fill(String(Math.floor(seconds / 60)));
  await card.getByRole('textbox', { name: 'Secondes', exact: true }).fill(String(seconds % 60));
}

/** Ouvre « Activité », rangée dans le menu du compte (ou « Plus de commandes » sur un écran étroit). */
export async function openActivity(view) {
  const account = view.getByRole('button', { name: /^Mon compte/u });
  await (await account.isVisible() ? account : view.getByRole('button', { name: /^Plus de commandes/u })).click();
  await view.getByRole('menuitem', { name: /^Activité/u }).click();
}

/** Arme un outil comme le fait sa touche, sans passer par le panneau. */
/** Un raccourci d’une lettre choisit un outil quand rien n’est sélectionné ; sinon la lettre s’écrit dans l’objet. */
export async function armTool(view, key) {
  const canvas = view.getByTestId('board-canvas');
  await canvas.focus();
  await canvas.press('Escape');
  await canvas.press(key);
}

/** Le tableau reçoit le clavier : par son canevas, ou par le champ discret d’un objet choisi à la souris, prêt pour la frappe. */
export async function expectBoardFocused(view) {
  await expect(view.locator('[data-testid="board-canvas"]:focus, [data-testid="canvas-typing-field"]:focus')).toHaveCount(1);
}

export async function showObjectProperties(page, section) {
  const properties = page.getByRole('complementary', { name: 'Propriétés', exact: true });
  if (!await properties.isVisible()) await choosePaletteCommand(page, 'Propriétés de l’objet');
  await expect(properties).toBeVisible();
  if (section) {
    const title = properties.locator('summary').getByText(section, { exact: true });
    if (!await title.evaluate(element => element.closest('details').open)) await title.click();
  }
  return properties;
}

/** Propriétés d’une sélection multiple : la palette ne les propose pas, le menu contextuel si. */
export async function showSelectionProperties(page) {
  await page.getByTestId('board-canvas').press('Shift+F10');
  await chooseContextCommand(page.getByRole('menu', { name: 'Actions de la sélection', exact: true }), 'Propriétés');
  const properties = page.getByRole('complementary', { name: 'Propriétés', exact: true });
  await expect(properties).toBeVisible();
  return properties;
}

export async function chooseLibraryImport(page, format) {
  await page.getByRole('button', { name: 'Autres créations', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Importer', exact: true }).click();
  const chooser = page.getByRole('dialog', { name: 'Choisir un format d’import', exact: true });
  await chooser.getByRole('button', { name: format, exact: true }).click();
}

const wheelModes = { auto: 'Détection automatique', mouse: 'Souris', trackpad: 'Pavé tactile' };
export async function setCanvasWheelMode(page, mode) {
  const panel = await showBoardOptionsGroup(page, 'Navigation');
  const choice = panel.getByRole('button', { name: wheelModes[mode], exact: true });
  await choice.click();
  await expect(choice).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
}

/** Rubrique ouverte dans la fenêtre « Réglages du tableau » ; rend sa partie droite. */
export async function openBoardSettings(view, section = 'Général', input = 'click') {
  const dialog = view.getByRole('dialog', { name: 'Réglages du tableau', exact: true });
  if (!await dialog.isVisible()) await activate((await showBoardOptionsGroup(view, 'Options', input)).getByRole('button', { name: 'Réglages du tableau', exact: true }), input);
  await expect(dialog).toBeVisible();
  const region = dialog.getByRole('region', { name: section, exact: true });
  const tabs = dialog.getByRole('navigation', { name: 'Rubriques des réglages', exact: true });
  await expect(tabs).toBeVisible();
  if (!await region.isVisible()) await activate(tabs.getByRole('button', { name: section, exact: true }), input);
  await expect(region).toBeVisible();
  return region;
}

const menuGroups = ['Informations', 'Options', 'Navigation', 'Exporter'];

/** Rubrique d’un volet du menu du titre ou, pour les commandes moins courantes, de la fenêtre « Réglages du tableau ». */
export async function showBoardOptionsGroup(view, name, input = 'click') {
  if (!menuGroups.includes(name)) return openBoardSettings(view, name, input);
  const panel = await openBoardMenu(view, input);
  if (await panel.getAttribute('aria-label') === name) return panel;
  // Sur un écran étroit, le sous-menu ouvert cache la liste.
  const back = panel.getByRole('button', { name: 'Retour aux options du tableau', exact: true });
  const group = panel.getByRole('button', { name, exact: true });
  if (await back.isVisible() && !await group.isVisible()) await activate(back, input);
  await activate(group, input);
  await expect(panel).toHaveAttribute('aria-label', name);
  return panel;
}

const exportContents = { 'les zones': /^Une page par zone/u, 'les zones sélectionnées': /^La sélection/u, 'la sélection': /^La sélection/u, 'cette partie': /partie/u };

/** Ouvre la fenêtre d’export depuis le menu du titre et y choisit ce que dit la commande ; le bouton du même nom lance l’export. */
export async function openExport(view, command, input = 'click') {
  const dialog = view.getByRole('dialog', { name: 'Exporter', exact: true });
  if (!await dialog.isVisible()) await activate((await openBoardMenu(view, input)).getByRole('button', { name: /^Exporter/u }), input);
  await expect(dialog).toBeVisible();
  await chooseExport(dialog, command);
  return dialog;
}

export async function chooseExport(dialog, command) {
  const [, content, name] = /^Exporter (?:(.+) )?en (.+)$/u.exec(command) ?? [];
  const format = command === 'Exporter le tableau (JSON)' ? 'JSON' : content === 'l’organigramme' ? 'Organigramme (CSV)' : name;
  // Le bouton radio couvre toute sa case, sans être dessiné.
  await dialog.getByRole('radio', { name: format, exact: true }).check();
  const contents = dialog.getByRole('group', { name: 'Contenu', exact: true });
  if (await contents.count()) await contents.getByRole('radio', { name: exportContents[content] ?? 'Tout le tableau' }).check();
  await expect(dialog.getByRole('button', { name: command, exact: true })).toBeVisible();
}

export function outlineActionsTrigger(plan, label) {
  return plan.getByRole('button', { name: `Actions pour ${label}`, exact: true });
}

export function presentationOutlinePanel(page) {
  return page.getByRole(page.viewportSize().width < 840 ? 'dialog' : 'complementary', { name: 'Plan de présentation', exact: true });
}

/** Présente, puis quitte le plein écran ouvert d’office : le navigateur y garde Échap pour lui. */
export async function presentInWindow(page, from = page) {
  await from.getByRole('button', { name: 'Présenter', exact: true }).click();
  await leaveFullscreen(page);
}

const barMenu = page => page.getByRole('button', { name: 'Autres commandes de présentation', exact: true });

/** Commande rangée derrière « … », dans la barre de présentation. Seule de son espèce, elle garde son bouton. */
export async function chooseBarCommand(page, name, input = 'click') {
  const direct = page.getByRole('region', { name: 'Commandes de présentation', exact: true }).getByRole('button', { name, exact: true });
  await expect(barMenu(page).or(direct).first()).toBeVisible();
  const act = target => input === 'keyboard' ? target.press('Enter') : target.click();
  if (await direct.count()) return act(direct);
  await act(barMenu(page));
  await act(page.getByRole('menu', { name: 'Autres commandes de présentation', exact: true }).getByRole(/^(Notes|Commentaires|Pointeur)/.test(name) ? 'menuitemcheckbox' : 'menuitem', { name, exact: true }));
}

/** Ouvre le menu de la barre, vérifie ses commandes, puis le referme. Une commande seule est dans la barre, sans menu. */
export async function inBarMenu(page, check) {
  const region = page.getByRole('region', { name: 'Commandes de présentation', exact: true });
  await expect(region.getByRole('button', { name: /^(Terminer|Quitter) la présentation$/u })).toBeVisible();
  if (!await barMenu(page).count()) return check(name => region.getByRole('button', { name, exact: true }));
  await barMenu(page).click();
  const menu = page.getByRole('menu', { name: 'Autres commandes de présentation', exact: true });
  await expect(menu).toBeVisible();
  await check(name => menu.getByRole(/^(Notes|Commentaires|Pointeur)/.test(name) ? 'menuitemcheckbox' : 'menuitem', { name, exact: true }));
  // En plein écran, Échap appartient au navigateur : le bouton referme aussi.
  await barMenu(page).click();
  await expect(menu).toHaveCount(0);
}

export async function leaveFullscreen(page, input) {
  // Le bouton de la barre ne change de nom qu’une fois le plein écran ouvert.
  const region = page.getByRole('region', { name: 'Commandes de présentation', exact: true });
  await expect.poll(() => page.evaluate(() => document.fullscreenElement !== null)).toBe(true);
  await expect(region.getByRole('button', { name: 'Plein écran', exact: true })).toHaveCount(0);
  await chooseBarCommand(page, 'Quitter le plein écran', input);
  await expect.poll(() => page.evaluate(() => document.fullscreenElement === null)).toBe(true);
}

export async function openOutlineActions(plan, label, input = 'click') {
  const trigger = outlineActionsTrigger(plan, label);
  if (input === 'keyboard') await trigger.press('Enter');
  else await trigger.click();
  return plan.page().getByRole('menu', { name: `Actions pour ${label}`, exact: true });
}

export async function chooseOutlineAction(plan, label, action, input = 'click') {
  const menu = await openOutlineActions(plan, label, input);
  const item = menu.getByRole('menuitem', { name: action, exact: true });
  if (input === 'keyboard') await item.press('Enter');
  else await item.click();
}

export async function makeBoard(page, name) {
  await page.locator('#create-board').click();
  await page.getByLabel('Nom du tableau').fill(name);
  await page.getByRole('button', { name: 'Créer le tableau', exact: true }).click();
  await expect(page.locator('#board-app')).toBeVisible();
  await expect(page.locator('#connection-status')).toContainText('En direct');
  const id = new URL(page.url()).searchParams.get('board');
  expect(id).toBeTruthy();
  return id;
}

export async function share(page, email, role) {
  await page.locator('#share-board').click();
  const dialog = page.getByRole('dialog', { name: /^Partager « /u });
  await dialog.getByLabel('Adresse e-mail').fill(email);
  await dialog.locator('select[name="role"]').selectOption(role);
  await dialog.getByRole('button', { name: 'Inviter', exact: true }).click();
  await expect(dialog.getByRole('status').filter({ hasText: /a maintenant accès/u })).toBeVisible();
  await sharingView(dialog, 'people');
  await expect(dialog.getByText(email)).toBeVisible();
  await dialog.getByRole('button', { name: 'Fermer', exact: true }).click();
}

/** Fenêtre « Partager » : `share` est la vue du départ, `people` la liste des accès, `advanced` les réglages, dont `invitations` et `board` ouvrent un autre onglet. */
export async function sharingView(dialog, view) {
  const back = dialog.getByRole('button', { name: 'Retour', exact: true });
  if (await back.isVisible()) await back.click();
  if (view === 'people') await dialog.getByRole('button', { name: /^(\d+ personnes? (a|ont) accès|Personnes ayant accès|Liste des accès)/u }).click();
  if (!['advanced', 'invitations', 'board'].includes(view)) return;
  await dialog.getByRole('button', { name: 'Réglages avancés', exact: true }).click();
  await dialog.getByRole('tab', { name: { advanced: 'Lien visiteur', invitations: 'Invitations', board: 'Tableau' }[view], exact: true }).click();
}

/** Adresse du lien visiteur, rangée dans les réglages avancés : elle se lit sans quitter la vue ouverte. */
export const visitorAddress = (dialog, name = 'Lien de lecture seule') => dialog.getByRole('textbox', { name, exact: true, includeHidden: true });

/**
 * Fixe la vue de départ, ouvre le tableau et attend que le canevas l’ait prise : les positions calculées ensuite sont justes.
 * `owner` est la page qui a le droit de fixer cette vue, quand une autre personne ouvre le tableau.
 */
export async function openAtStartView(page, boardId, view = { x: 0, y: 0, zoom: 1 }, owner = page) {
  const path = '/api/boards/' + boardId;
  expect((await owner.request.put(path + '/start-view', { data: view })).status()).toBe(200);
  const views = [];
  page.on('websocket', socket => {
    if (new URL(socket.url()).pathname !== path + '/live') return;
    socket.on('framesent', ({ payload }) => {
      const message = JSON.parse(String(payload));
      if (message.type === 'view') views.push(message.view);
    });
  });
  await page.goto('/?board=' + boardId);
  await expect(page.locator('#connection-status')).toContainText(/En direct|Live/u);
  await expect.poll(() => views.at(-1)).toMatchObject(view);
  return views;
}

/** Chaque ouverture se fait comme une première visite : à la vue de départ, et non là où la page a quitté le tableau. */
export const alwaysFirstVisit = target => target.addInitScript(() => {
  for (const key of Object.keys(localStorage)) if (key.startsWith('canevif:last-views:')) localStorage.removeItem(key);
});

/** Attend que l’écran montre l’action précédente, confirmée, et offre la commande. Demandée plus tôt, une annulation attend son tour. */
async function historyReady(view, name) {
  const painted = () => view.evaluate(() => new Promise(resolve => { requestAnimationFrame(() => requestAnimationFrame(resolve)); }));
  await painted();
  await expect(view.getByRole('button', { name, exact: true })).toBeEnabled();
  await painted();
}

/**
 * Ce que cette page a reçu du tableau, à appeler avant de l’ouvrir : le serveur connaît un changement avant la page d’une autre personne.
 * La fonction rendue attend que la page affiche l’état actuel du serveur.
 */
export function followBoard(view, boardId) {
  let received = -1;
  view.on('websocket', socket => {
    if (new URL(socket.url()).pathname !== `/api/boards/${boardId}/live`) return;
    socket.on('framereceived', ({ payload }) => {
      const message = JSON.parse(String(payload));
      if (!['snapshot', 'op', 'ops'].includes(message.type)) return;
      for (const { revision } of message.operations ?? [message]) received = Math.max(received, revision);
    });
  });
  return async () => {
    const { revision } = await (await view.request.get(`/api/boards/${boardId}`)).json();
    await expect.poll(() => received, { message: 'La page doit recevoir l’état du serveur' }).toBeGreaterThanOrEqual(revision);
    await view.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  };
}

export async function undoReady(view) {
  await historyReady(view, 'Annuler (Ctrl+Z)');
}

export async function redoReady(view) {
  await historyReady(view, 'Rétablir (Ctrl+Maj+Z)');
}

export async function openBoardHistory(page) {
  await (await openBoardMenu(page)).getByRole('button', { name: 'Journal d’activité', exact: true }).click();
}

/** Historique plein écran des versions, depuis le menu du titre s’il n’est pas déjà ouvert. */
export async function openVersionHistory(page) {
  const history = page.getByRole('dialog', { name: 'Historique des versions', exact: true });
  if (!await history.isVisible()) await (await openBoardMenu(page)).getByRole('button', { name: 'Historique des versions', exact: true }).click();
  await expect(history.getByRole('slider', { name: 'Version affichée' })).toBeVisible();
  await expect(history.getByText('Chargement des versions…')).toHaveCount(0);
  return history;
}

/** Amène la frise sur une version : par son drapeau, ou en remontant le temps pour une version automatique. */
export async function showVersion(page, name) {
  const history = await openVersionHistory(page);
  const flag = history.getByRole('button', { name: `Afficher la version ${name}`, exact: true });
  const slider = history.getByRole('slider', { name: 'Version affichée' });
  // Les repères arrivent avec la frise : les compter plus tôt faisait remonter le temps pour rien.
  await expect(slider).toBeVisible();
  if (await flag.count()) await flag.click();
  else while (await slider.getAttribute('aria-valuetext') !== name) await history.getByRole('button', { name: 'Version précédente', exact: true }).click();
  await expect(slider).toHaveAttribute('aria-valuetext', new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(,|$)`));
  return history;
}

/** Nom affiché d’une version automatique : sa date, à l’heure du navigateur. */
export async function automaticVersionName(page, { createdAt }) {
  return `Version automatique du ${await page.evaluate(at => new Intl.DateTimeFormat('fr',
    { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(at)), createdAt)}`;
}

export const versionActions = (page, name) => page.getByRole('dialog', { name: 'Historique des versions', exact: true })
  .getByRole('button', { name: `Actions pour la version ${name}`, exact: true });

export async function chooseVersionAction(page, name, action) {
  await showVersion(page, name);
  await versionActions(page, name).click();
  await page.getByRole('menuitem', { name: action, exact: true }).click();
}

/** Détails, comparaison et partage d’une version. */
export async function openVersionDetails(page, name) {
  await chooseVersionAction(page, name, 'Détails et partage de la version');
  const details = page.getByRole('dialog', { name, exact: true });
  await expect(details).toBeVisible();
  return details;
}

/** Ferme l’historique et rend la main au tableau. */
export async function closeVersionHistory(page) {
  const history = page.getByRole('dialog', { name: 'Historique des versions', exact: true });
  await history.getByRole('button', { name: 'Revenir au tableau', exact: true }).click();
  await expect(history).toHaveCount(0);
}

/** Surface que les barres et le volet laissent visible, et son centre : c’est là que la vue cadre un objet. En pixels, depuis le coin du canevas. */
export async function freeAreaCenter(page) {
  return page.getByTestId('board-canvas').evaluate(canvas => {
    const box = canvas.getBoundingClientRect();
    const bar = selector => {
      const bounds = document.querySelector(selector)?.getBoundingClientRect();
      return bounds?.width && bounds.height ? bounds : undefined;
    };
    const compact = innerWidth < 840;
    const top = Math.max(0, (bar('.board-header')?.bottom ?? box.top) - box.top);
    const bottom = Math.max(0, box.bottom - (bar('.board-bottom')?.top ?? box.bottom));
    const left = compact ? 0 : Math.max(0, Math.ceil((bar('.board-toolbar')?.right ?? box.left) - box.left));
    const right = compact ? 0 : Math.max(0, Math.ceil(box.right - (bar('.side-panel-column')?.left ?? box.right)));
    return { x: (left + box.width - right) / 2, y: (top + box.height - bottom) / 2, width: box.width, height: box.height,
      left, top, right: box.width - right, bottom: box.height - bottom };
  });
}

/** Réseau lent, du serveur vers la page : après `hold`, les messages du direct attendent `confirm`. À poser avant d’ouvrir la page. */
export async function slowReceipts(page, sent) {
  const late = [];
  let slow = false;
  let down = false;
  let lost;
  let live;
  await page.routeWebSocket(url => url.pathname.endsWith('/live'), socket => {
    if (down) { void socket.close(); return; }
    live = socket;
    const server = socket.connectToServer();
    if (sent) socket.onMessage(wire => {
      const message = JSON.parse(String(wire));
      sent(message);
      if (message.type === lost) return;
      server.send(wire);
    });
    server.onMessage(wire => {
      if (slow) late.push(wire);
      else socket.send(wire);
    });
  });
  const confirm = () => late.splice(0).forEach(wire => live.send(wire));
  const waiting = type => late.filter(wire => !type || JSON.parse(String(wire)).type === type).length;
  return { hold: () => { slow = true; }, waiting, confirm, resume: () => { slow = false; confirm(); }, cut: () => live.close(),
    /** Coupure qui dure : la page ne retrouve le direct qu’après `up`. Les réponses en route sont perdues. */
    down: () => { down = true; slow = false; late.length = 0; return live.close(); }, up: () => { down = false; lost = undefined; },
    /** Les messages de ce type n’arrivent plus au serveur, jusqu’à `up`. */
    lose: type => { lost = type; } };
}

/** Range des notes déjà créées dans une zone en grille. */
export async function gridAreaByApi(page, boardId, noteIds, area) {
  const path = `/api/boards/${boardId}`;
  const { board, draftScope, revision, objects } = await (await page.request.get(path)).json();
  const response = await page.request.post(`${path}/grid-areas`, { headers: { 'X-Canevif-Account': board.ownerId }, data: {
    id: randomUUID(), draftScope, observedRevision: revision,
    areas: [{ id: randomUUID(), expected: null, next: { ...area, noteIds } }],
    notes: objects.filter(({ id }) => noteIds.includes(id)).map(({ id, x, y, w, h }) => ({ id, expected: { x, y, w, h, parentId: null } })),
  } });
  expect(response.status()).toBe(200);
}

/** Une autre personne écrit sur le tableau, sans passer par l’écran testé. */
export function writeAs(member, boardId, body) {
  return member.evaluate(({ boardId, op }) => new Promise((resolve, reject) => {
    const socket = new WebSocket(`${location.origin.replace('http', 'ws')}/api/boards/${boardId}/live`);
    const timer = setTimeout(() => reject(new Error('Member write timed out')), 5_000);
    const finish = (settle, value) => { clearTimeout(timer); socket.close(); settle(value); };
    socket.addEventListener('error', () => finish(reject, new Error('Member connection interrupted')));
    socket.addEventListener('message', ({ data }) => {
      const message = JSON.parse(data);
      if (message.type === 'snapshot') socket.send(JSON.stringify({ type: 'op', draftScope: message.draftScope, op }));
      if (message.type === 'error') finish(reject, new Error(message.code));
      if (message.type === 'op' && message.op.id === op.id) finish(resolve, message.revision);
    });
  }), { boardId, op: { id: randomUUID(), ...body } });
}

/** Presse-papiers employé au clavier dans une autre page, comme par une personne : l’autorisation de le lire n’existe que sous Chromium. */
async function inAnotherPage(page, act) {
  const other = await page.context().newPage();
  try {
    await other.setContent('<textarea></textarea>');
    return await act(other.locator('textarea'));
  } finally {
    await other.close();
    await page.bringToFront();
  }
}
export const pastedText = page => inAnotherPage(page, async field => {
  await field.press('ControlOrMeta+v');
  return field.inputValue();
});
export const copyText = (page, text) => inAnotherPage(page, async field => {
  await field.fill(text);
  await field.press('ControlOrMeta+a');
  await field.press('ControlOrMeta+c');
});

/** Message qui annonce une commande abandonnée faute de réponse. */
export const droppedCommand = page => page.getByText('Commande non appliquée : un texte ou un enregistrement précédent reste à terminer. Réessayez ensuite.', { exact: true });

/** Remplace la sortie audio, absente en CI, et retient chaque note que la page demande à jouer. À poser avant d’ouvrir la page. */
export const recordNotes = view => view.addInitScript(() => {
  window.notes = [];
  const parameter = () => ({ value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} });
  window.AudioContext = class {
    state = 'running';
    currentTime = 0;
    destination = {};
    createGain() { return { gain: parameter(), connect: node => node }; }
    createOscillator() {
      const frequency = parameter();
      return { frequency, connect: node => node, start: () => window.notes.push(frequency.value), stop() {} };
    }
  };
});
export const playedNotes = view => view.evaluate(() => window.notes);
export const marimba = [392, 494, 587, 784];

/** Repères d’alignement éteints, comme dans Affichage : pour les parcours qui vérifient au point près où un geste dépose un objet. */
export async function withoutGuides(page) {
  await page.context().addInitScript(() => {
    const read = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key) {
      return read.call(this, key) ?? (key.startsWith('canevif.grid-preferences.v2:') ? '{"style":"dots","snap":false,"align":false}' : null);
    };
  });
}

/** Valide la fenêtre d’explication du mode privé dès qu’elle paraît, comme le ferait la personne. Son propre essai s’en passe. */
export const acknowledgePrivateMode = context => context.addInitScript(readPrivateIntro);
function readPrivateIntro() {
  return setInterval(() => {
    const { dataset } = document.documentElement;
    if (!document.querySelector('.private-bar')) delete dataset.privateModeRead;
    const confirm = [...document.querySelectorAll('dialog[open] button')].find(({ textContent }) => textContent === 'J’ai compris');
    if (!confirm) return;
    confirm.click();
    dataset.privateModeRead = 'true';
  }, 50);
}

/** Attend que cette personne, qui n’écrit pas, ait lu et validé l’explication de la manche en cours. */
export const privateModeRead = page => expect(page.locator('html')).toHaveAttribute('data-private-mode-read', 'true');

/** Retarde l’affichage qui suit une réponse, une fois `slow` appelé : plusieurs images passent avant lui, comme sur une machine chargée. */
export async function slowDrawing(page) {
  await page.addInitScript(() => {
    const { postMessage } = MessagePort.prototype;
    MessagePort.prototype.postMessage = function (...message) {
      if (window.slowDrawing) setTimeout(() => postMessage.apply(this, message), 150);
      else postMessage.apply(this, message);
    };
  });
}
export const slow = (page, on = true) => page.evaluate(value => { window.slowDrawing = value; }, on);
