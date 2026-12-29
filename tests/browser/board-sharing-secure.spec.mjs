import { expect, test } from '@playwright/test';
import { chooseAccountCommand } from './home-support.mjs';
import { certificates, secureApp } from './secure-app.mjs';
import { createBoardByApi, registerByApi, sharingView, visitorAddress } from './support.mjs';

const button = (scope, name) => scope.getByRole('button', { name, exact: true });

test.use({ trace: 'off', screenshot: 'off' });
test.skip(!certificates, 'Requires the short-lived loopback HTTPS fixture certificates.');

async function openSharing(page, boardId) {
  await page.goto(`/?board=${boardId}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await page.locator('#share-board').click();
  return page.getByRole('dialog', { name: /^Partager « /u });
}

async function recordCopies(page) {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { value: { async writeText(text) {
      if (window.refuseCopies) throw new Error('refus');
      window.copiedLink = text;
    } } });
  });
}

test('on a secure instance an address prepares a single-use invitation with its message, then its right changes in place', async ({ browser }) => {
  await secureApp(browser, 3, async ([owner, guest, late]) => {
    await Promise.all([registerByApi(owner, 'Gaël Propriété'), registerByApi(guest, 'Inès Terrain'), registerByApi(late, 'Jo Retard')]);
    const boardId = await createBoardByApi(owner, 'Atelier & « suite »');
    const dialog = await openSharing(owner, boardId);
    const invite = dialog.getByRole('region', { name: 'Inviter des personnes', exact: true });
    // Les options d’une invitation n’apparaissent qu’avec une adresse.
    await expect(button(invite, 'Ajouter un message')).toHaveCount(0);
    await invite.getByLabel('Adresse e-mail').fill('ines@example.test, jo@example.test');
    await button(invite, 'Ajouter un message').click();
    await invite.getByLabel('Message de l’invitation').fill('À demain,\nmerci.');
    await invite.getByLabel('Rôle', { exact: true }).selectOption({ label: 'Peut commenter' });
    await button(invite, 'Inviter').click();
    const prepared = dialog.getByRole('group', { name: 'Invitations en attente', exact: true });
    await expect(prepared.getByRole('listitem')).toHaveCount(2);
    const mail = new URL(await prepared.getByRole('link', { name: 'Écrire à ines@example.test', exact: true }).getAttribute('href'));
    expect([mail.protocol, mail.pathname, mail.searchParams.get('subject')]).toEqual(['mailto:', 'ines@example.test', 'Invitation au tableau « Atelier & « suite » »']);
    const body = mail.searchParams.get('body');
    expect(body).toMatch(/^À demain,\r\nmerci\.\r\n\r\n/u);
    const [address] = body.match(/https:\S+#invite=[a-f0-9]{64}/u);
    // Personne n’est ajouté avant d’avoir ouvert l’invitation.
    await expect(dialog.getByRole('button', { name: /^1 personne a accès.*2 invitations en attente$/u })).toBeVisible();

    await guest.goto(address);
    await expect(guest.locator('#connection-status')).toContainText('En direct');
    await late.goto(address);
    await expect(late.getByText('Cette invitation a expiré ou a déjà été utilisée.')).toBeVisible();

    const right = dialog.getByRole('combobox', { name: 'Droit de Inès Terrain', exact: true });
    await sharingView(dialog, 'people');
    await expect(right).toHaveValue('commenter');
    await right.selectOption({ label: 'Peut modifier' });
    await expect(dialog.getByText('Droit de Inès Terrain modifié.', { exact: true })).toBeVisible();
    await expect(guest.getByRole('button', { name: 'Post-it (N)', exact: true })).toBeEnabled();

    // L’invitation a déjà servi : en préparer une autre ne change pas le droit déjà donné, et la fenêtre le dit.
    await sharingView(dialog, 'share');
    await invite.getByLabel('Adresse e-mail').fill('ines@example.test');
    await invite.getByLabel('Rôle', { exact: true }).selectOption({ label: 'Peut voir' });
    await button(invite, 'Inviter').click();
    await expect(invite.getByText('L’invitation précédente de ines@example.test n’était plus valable : utilisée, annulée ou expirée. Si cette personne a déjà accès, changez son droit dans la liste.', { exact: true })).toBeVisible();
    await sharingView(dialog, 'people');
    await expect(right).toHaveValue('editor');

    // Annulée par son auteur, l’invitation n’a pas servi : en préparer une autre ne dit pas le contraire.
    await sharingView(dialog, 'share');
    await prepared.getByRole('button', { name: 'Annuler l’invitation de ines@example.test', exact: true }).click();
    await expect(dialog.getByText('Invitation annulée.', { exact: true })).toBeVisible();
    await invite.getByLabel('Adresse e-mail').fill('ines@example.test');
    await button(invite, 'Inviter').click();
    await expect(prepared.getByRole('link', { name: 'Écrire à ines@example.test', exact: true })).toBeVisible();
    await expect(invite.getByText(/n’était plus valable/u)).toHaveCount(0);
  });
});

test('inviting the same address again replaces the former link, and a pending invitation is cancelled before it is used', async ({ browser }) => {
  await secureApp(browser, 2, async ([owner, guest]) => {
    await Promise.all([registerByApi(owner, 'Gaël Propriété'), registerByApi(guest, 'Inès Terrain')]);
    const boardId = await createBoardByApi(owner, 'Atelier remplacé');
    const dialog = await openSharing(owner, boardId);
    const invite = dialog.getByRole('region', { name: 'Inviter des personnes', exact: true });
    const prepared = dialog.getByRole('group', { name: 'Invitations en attente', exact: true });
    const mail = prepared.getByRole('link', { name: /^Écrire à ines@example\.test$/iu });
    const send = async (right, address = 'ines@example.test') => {
      const former = await mail.count() ? await mail.getAttribute('href') : '';
      await invite.getByLabel('Adresse e-mail').fill(address);
      await invite.getByLabel('Rôle', { exact: true }).selectOption({ label: right });
      await button(invite, 'Inviter').click();
      await expect(prepared.getByRole('listitem').getByText(`${right} · jusqu’au`)).toBeVisible();
      await expect(mail).not.toHaveAttribute('href', former);
      return new URL(await mail.getAttribute('href')).searchParams.get('body').match(/https:\S+#invite=[a-f0-9]{64}/u)[0];
    };
    const refused = async address => {
      await guest.goto('about:blank');
      await guest.goto(address);
      await expect(guest.getByText('Cette invitation a expiré ou a déjà été utilisée.')).toBeVisible();
    };
    // La même adresse, écrite avec d’autres majuscules, désigne la même personne.
    const strong = await send('Peut modifier', 'Ines@Example.test');
    const weak = await send('Peut voir');
    await expect(prepared.getByRole('listitem')).toHaveCount(1);
    await refused(strong);

    await button(prepared, 'Annuler l’invitation de ines@example.test').click();
    await expect(prepared).toHaveCount(0);
    await expect(invite.getByLabel('Adresse e-mail')).toBeFocused();
    await refused(weak);

    // Fenêtre refermée : l’invitation reste dans la liste, avec son lien tant que l’onglet vit.
    await invite.getByLabel('Adresse e-mail').fill('ines@example.test');
    await invite.getByLabel('Durée du lien').selectOption({ label: '7 jours' });
    const forgotten = await send('Peut commenter');
    await button(dialog, 'Fermer').click();
    await owner.locator('#share-board').click();
    await sharingView(dialog, 'people');
    await expect(mail).toBeVisible();
    // Page rechargée : seuls le droit et l’échéance sont connus du serveur.
    await openSharing(owner, boardId);
    await sharingView(dialog, 'people');
    await expect(prepared.getByText('Lien d’invitation', { exact: true })).toBeVisible();
    await expect(mail).toHaveCount(0);
    await sharingView(dialog, 'invitations');
    await button(dialog, 'Annuler les invitations en attente').click();
    await expect(dialog.getByText('1 invitation annulée.', { exact: true })).toBeVisible();
    await refused(forgotten);
    await button(dialog, 'Annuler les invitations en attente').click();
    await expect(dialog.getByText('Aucune invitation en attente.', { exact: true })).toBeVisible();
  });
});

test('browsing the rights with the keyboard opens nothing, and a removed link leaves its passphrase required', async ({ browser }) => {
  await secureApp(browser, 1, async ([owner]) => {
    await registerByApi(owner, 'Kim Propriété');
    const boardId = await createBoardByApi(owner, 'Atelier au clavier');
    const dialog = await openSharing(owner, boardId);
    const anyone = dialog.getByRole('region', { name: 'Toute autre personne avec le lien', exact: true });
    const access = anyone.getByRole('combobox');
    const address = visitorAddress(dialog);
    const link = async () => (await (await owner.request.get(`/api/boards/${boardId}/visitor-link`, {
      headers: { 'X-Canevif-Account': (await (await owner.request.get('/api/auth/me')).json()).user.id } })).json()).link;
    await expect(access).toBeEnabled();
    // Une flèche sur la liste fermée ne fait que préparer le choix, ou ouvre la liste selon le système.
    await access.focus();
    await access.press('ArrowDown');
    await access.press('Escape');
    await expect(access).toHaveValue('none');
    await expect(access).toBeFocused();
    await expect(dialog).toBeVisible();
    expect(await link()).toBeNull();

    await sharingView(dialog, 'advanced');
    const settings = dialog.getByRole('region', { name: 'Réglages du lien visiteur', exact: true });
    const secret = settings.getByLabel('Phrase secrète', { exact: true });
    await settings.getByRole('checkbox', { name: 'Protéger par une phrase secrète', exact: true }).check();
    await secret.fill('Une phrase de recette');
    await sharingView(dialog, 'share');
    await access.selectOption({ label: 'Peut voir' });
    await expect(address).toHaveValue(/#visiteur=/u);
    expect((await link()).protected).toBe(true);

    // Le lien retiré, le suivant reste protégé : rouvrir l’accès ne perd pas la phrase secrète en silence.
    await access.selectOption({ label: 'Aucun accès' });
    await expect(anyone.getByText('Lien retiré.', { exact: true })).toBeVisible();
    await expect(anyone.getByText(/Le prochain lien demandera une phrase secrète\.$/u)).toBeVisible();
    await expect(secret).toBeHidden();
    await access.selectOption({ label: 'Peut voir' });
    // La fenêtre montre d’elle-même les réglages, curseur dans la phrase à saisir.
    await expect(settings.getByRole('alert')).toHaveText(/^Saisissez d’abord la phrase secrète/u);
    await expect(secret).toBeFocused();
    await sharingView(dialog, 'share');
    await expect(access).toHaveValue('none');
    expect(await link()).toBeNull();
  });
});

/** Un lien créé avec une autre clé : le serveur ne sait plus en recalculer l’adresse. */
const forgetAddresses = page => page.route(url => url.pathname.endsWith('/visitor-link'), async route => {
  if (route.request().method() !== 'GET') return route.fallback();
  const response = await route.fetch();
  const { token, ...body } = await response.json();
  return route.fulfill({ response, json: body });
});

test('anyone with the link gets nothing by default, then the chosen right until the link is replaced or closed', async ({ browser }) => {
  await secureApp(browser, 2, async ([owner, guest], origin) => {
    await registerByApi(owner, 'Kim Propriété');
    const boardId = await createBoardByApi(owner, 'Atelier ouvert');
    await recordCopies(owner);
    let dialog = await openSharing(owner, boardId);
    const copied = async () => {
      await button(dialog, 'Copier le lien').click();
      await expect(button(dialog, 'Lien copié')).toBeVisible();
      return owner.evaluate(() => window.copiedLink);
    };
    const anyone = () => dialog.getByRole('region', { name: 'Toute autre personne avec le lien', exact: true });
    const access = () => anyone().getByRole('combobox');
    const address = name => visitorAddress(dialog, name);
    const opens = async url => {
      await guest.goto('about:blank');
      await guest.goto(url);
      await guest.getByRole('button', { name: 'Entrer en visiteur', exact: true }).click();
    };
    await expect(access()).toHaveValue('none');
    await expect(anyone().getByRole('option')).toHaveText(['Aucun accès', 'Peut voir', 'Peut modifier']);
    expect(await copied()).toBe(`${origin}/?board=${boardId}`);

    await access().selectOption({ label: 'Peut voir' });
    await expect(address('Lien de lecture seule')).toHaveValue(new RegExp(`/visiteur#visiteur=[\\w-]{43}&tableau=${boardId}$`, 'u'));
    const first = await address('Lien de lecture seule').inputValue();
    // Un seul bouton : il donne le lien qui marche pour tous.
    expect(await copied()).toBe(first);
    await opens(first);
    await expect(guest.getByText('Lecture seule', { exact: true })).toBeVisible();

    // L’adresse se retrouve en rouvrant la fenêtre, et après un rechargement.
    await button(dialog, 'Fermer').click();
    await owner.locator('#share-board').click();
    await expect(address('Lien de lecture seule')).toHaveValue(first);
    dialog = await openSharing(owner, boardId);
    await expect(address('Lien de lecture seule')).toHaveValue(first);
    expect(await copied()).toBe(first);
    await forgetAddresses(owner);
    dialog = await openSharing(owner, boardId);
    await expect(access()).toHaveValue('read');
    await expect(address('Lien de lecture seule')).toHaveCount(0);
    // Sans adresse connue, copier demande alors lequel donner, et ne donne jamais l’autre en silence.
    const lost = dialog.getByRole('group', { name: 'Quel lien copier ?', exact: true });
    await owner.evaluate(() => { window.copiedLink = undefined; });
    await button(dialog, 'Copier le lien').click();
    await expect(lost).toBeVisible();
    expect(await owner.evaluate(() => window.copiedLink)).toBeUndefined();
    await button(lost, 'Annuler').click();
    await expect(button(dialog, 'Copier le lien')).toBeFocused();
    await button(dialog, 'Copier le lien').click();
    await button(lost, 'Copier le lien des membres').click();
    await expect.poll(() => owner.evaluate(() => window.copiedLink)).toBe(`${origin}/?board=${boardId}`);
    await expect(lost).toHaveCount(0);
    await expect(dialog.getByText('Lien des membres copié : il n’ouvre rien sans compte.', { exact: true })).toBeVisible();

    // Le droit change sans nouvelle adresse et sans sortir la personne qui regarde : elle peut écrire, puis de nouveau lire seulement.
    await owner.unrouteAll();
    dialog = await openSharing(owner, boardId);
    await expect(address('Lien de lecture seule')).toHaveValue(first);
    await expect(guest.getByText('Lecture seule', { exact: true })).toBeVisible();
    for (const [right, name, tools] of [['Peut modifier', 'Lien de contribution', 1], ['Peut voir', 'Lien de lecture seule', 0], ['Peut modifier', 'Lien de contribution', 1]]) {
      await access().selectOption({ label: right });
      await expect(anyone().getByText('Droit enregistré. Le lien reste le même.', { exact: true })).toBeAttached();
      await expect(address(name)).toHaveValue(first);
      await expect(anyone().getByRole('group')).toHaveCount(0);
      await expect(guest.locator('[data-tool="sticky"]')).toHaveCount(tools);
      await expect(guest.getByText('Lecture seule', { exact: true })).toHaveCount(1 - tools);
      await expect(guest.getByText('En direct', { exact: true })).toBeAttached();
    }

    await sharingView(dialog, 'advanced');
    const settings = dialog.getByRole('region', { name: 'Réglages du lien visiteur', exact: true });
    // La durée et la phrase se changent sans nouvelle adresse.
    await settings.getByRole('combobox', { name: 'Fin du lien', exact: true }).selectOption({ label: 'Dans 7 jours' });
    await button(settings, 'Enregistrer la durée').click();
    await expect(settings.getByText(/^Durée enregistrée : jusqu’au .+\. Le lien reste le même\.$/u)).toBeVisible();
    await button(settings, 'Ajouter une phrase secrète').click();
    await settings.getByLabel('Nouvelle phrase secrète', { exact: true }).fill('Une première phrase');
    await button(settings, 'Enregistrer la phrase').click();
    await sharingView(dialog, 'share');
    await expect(anyone().getByText(/Phrase secrète demandée\.$/u)).toBeVisible();
    await expect(address('Lien de contribution')).toHaveValue(first);
    await opens(first);
    await guest.getByLabel('Phrase secrète du lien', { exact: true }).fill('Une première phrase');
    await guest.getByLabel('Phrase secrète du lien', { exact: true }).press('Enter');
    await expect(guest.getByTestId('board-canvas')).toBeVisible();

    await sharingView(dialog, 'advanced');
    await button(settings, 'Créer un nouveau lien').click();
    await settings.getByRole('combobox', { name: 'Expiration du lien', exact: true }).selectOption({ label: '1 heure' });
    await expect(settings.getByRole('checkbox', { name: 'Protéger par une phrase secrète', exact: true })).toBeChecked();
    const renewal = settings.getByRole('group', { name: 'Créer un nouveau lien visiteur ?', exact: true });
    await renewal.getByLabel('Phrase secrète', { exact: true }).fill('trop court');
    await button(renewal, 'Créer un nouveau lien').click();
    await expect(settings.getByRole('alert')).toHaveText('La phrase secrète doit compter au moins 12 caractères visibles.');
    // Un refus de saisie ne coupe pas le lien en service.
    await guest.reload();
    await expect(guest.getByTestId('board-canvas')).toBeVisible();
    await renewal.getByLabel('Phrase secrète', { exact: true }).fill('Une phrase de recette');
    await button(renewal, 'Créer un nouveau lien').click();
    await expect(renewal).toHaveCount(0);
    await sharingView(dialog, 'share');
    await expect(anyone().getByText(/Phrase secrète demandée\.$/u)).toBeVisible();
    await expect(address('Lien de contribution')).not.toHaveValue(first);
    await opens(first);
    await expect(guest.getByRole('heading', { name: 'Visite indisponible', exact: true })).toBeVisible();
    await opens(await address('Lien de contribution').inputValue());
    await expect(guest.getByLabel('Phrase secrète du lien', { exact: true })).toBeVisible();

    await access().selectOption({ label: 'Aucun accès' });
    await expect(anyone().getByText('Lien retiré.', { exact: true })).toBeVisible();
    expect(await copied()).toBe(`${origin}/?board=${boardId}`);
  });
});

test('two tabs replacing one link: the second says the old link is gone, creates nothing, then shows the link in service', async ({ browser }) => {
  await secureApp(browser, 2, async ([owner, guest]) => {
    await registerByApi(owner, 'Kim Propriété');
    const boardId = await createBoardByApi(owner, 'Atelier à deux onglets');
    const anyone = dialog => dialog.getByRole('region', { name: 'Toute autre personne avec le lien', exact: true });
    const replace = async dialog => {
      await sharingView(dialog, 'advanced');
      const settings = dialog.getByRole('region', { name: 'Réglages du lien visiteur', exact: true });
      await button(settings, 'Créer un nouveau lien').click();
      await button(settings.getByRole('group', { name: 'Créer un nouveau lien visiteur ?', exact: true }), 'Créer un nouveau lien').click();
    };
    const first = await openSharing(owner, boardId);
    await anyone(first).getByRole('combobox').selectOption({ label: 'Peut voir' });
    await expect(visitorAddress(first)).toHaveValue(/#visiteur=/u);
    const tab = await owner.context().newPage();
    const second = await openSharing(tab, boardId);
    await expect(anyone(second).getByRole('combobox')).toHaveValue('read');

    // Le même droit choisi dans les deux onglets : un seul lien, une seule adresse.
    const initial = await visitorAddress(first).inputValue();
    for (const dialog of [first, second]) {
      await anyone(dialog).getByRole('combobox').selectOption({ label: 'Peut modifier' });
      await expect(visitorAddress(dialog, 'Lien de contribution')).toHaveValue(initial);
    }

    await replace(first);
    const address = visitorAddress(first, 'Lien de contribution');
    await expect(address).not.toHaveValue(initial);
    await expect(address).toHaveValue(/#visiteur=/u);
    await replace(second);
    await sharingView(second, 'share');
    await expect(anyone(second).getByRole('alert')).toHaveText('L’ancien lien est retiré ; le nouveau n’a pas pu être créé. Ce tableau a déjà un lien visiteur actif.');
    await expect(second.getByRole('textbox', { name: /^Lien de/u, includeHidden: true })).toHaveCount(0);
    await button(anyone(second), 'Actualiser le lien visiteur').click();
    await expect(anyone(second).getByRole('combobox')).toHaveValue('contribute');
    await expect(anyone(second).getByRole('alert')).toHaveCount(0);

    // Le lien créé par le premier onglet reste en service.
    await guest.goto(await address.inputValue());
    await guest.getByRole('button', { name: 'Entrer en visiteur', exact: true }).click();
    await expect(guest.getByTestId('board-canvas')).toBeVisible();
  });
});

test('a right changed whose answer is lost is never shown as it was: the window asks to refresh, then shows the right in service', async ({ browser }) => {
  await secureApp(browser, 1, async ([owner]) => {
    await registerByApi(owner, 'Kim Propriété');
    const boardId = await createBoardByApi(owner, 'Atelier à réponse perdue');
    const dialog = await openSharing(owner, boardId);
    const anyone = dialog.getByRole('region', { name: 'Toute autre personne avec le lien', exact: true });
    await anyone.getByRole('combobox').selectOption({ label: 'Peut modifier' });
    const address = await visitorAddress(dialog, 'Lien de contribution').inputValue();
    // Le serveur enregistre le nouveau droit ; sa réponse n’arrive pas.
    let kept;
    await owner.route(`**/api/boards/${boardId}/visitor-link/*`, async route => {
      kept = (await route.fetch()).status();
      await route.abort();
    }, { times: 1 });
    await anyone.getByRole('combobox').selectOption({ label: 'Peut voir' });
    await expect(button(anyone, 'Actualiser le lien visiteur')).toBeVisible();
    expect(kept).toBe(200);
    await expect(anyone.getByRole('alert')).toBeVisible();
    await expect(dialog.getByRole('textbox', { name: /^Lien de/u, includeHidden: true })).toHaveCount(0);
    await button(anyone, 'Actualiser le lien visiteur').click();
    await expect(anyone.getByRole('combobox')).toHaveValue('read');
    await expect(visitorAddress(dialog)).toHaveValue(address);
  });
});

test('one link for everyone: someone who has access enters with their account, a covered member joins, anyone else visits', async ({ browser }) => {
  await secureApp(browser, 4, async ([owner, member, covered, outsider], origin) => {
    await Promise.all([[owner, 'Gaël Propriété'], [member, 'Inès Terrain'], [covered, 'Noa Arrivée'], [outsider, 'Max Dehors']].map(([page, name]) => registerByApi(page, name)));
    const post = async (page, path, data = {}) => {
      const response = await page.request.post(path, { data });
      expect(response.ok(), path).toBe(true);
      return response.json();
    };
    const boardId = await createBoardByApi(owner, 'Atelier pour tous');
    const { token } = await post(owner, `/api/boards/${boardId}/invite`, { role: 'viewer', durationHours: 24 });
    await post(member, '/api/invites/redeem', { token });
    await recordCopies(owner);
    await owner.setViewportSize({ width: 390, height: 844 });
    const dialog = await openSharing(owner, boardId);
    // D’un coup d’œil, sur un téléphone aussi : rien ne défile et tout est dans l’écran.
    const whole = () => dialog.evaluate(node => node.scrollHeight <= node.clientHeight && node.scrollWidth <= node.clientWidth);
    expect(await whole()).toBe(true);
    await dialog.getByRole('region', { name: 'Toute autre personne avec le lien', exact: true }).getByRole('combobox').selectOption({ label: 'Peut modifier' });
    await button(dialog, 'Copier le lien').click();
    await expect(button(dialog, 'Lien copié')).toBeVisible();
    expect(await whole()).toBe(true);
    const link = await owner.evaluate(() => window.copiedLink);
    // Après un rechargement, le même lien se copie encore, sans question.
    await openSharing(owner, boardId);
    await button(dialog, 'Copier le lien').click();
    await expect(button(dialog, 'Lien copié')).toBeVisible();
    expect(await owner.evaluate(() => window.copiedLink)).toBe(link);

    await member.goto(link);
    await expect(member.locator('#connection-status')).toContainText('En direct');
    await expect(member).toHaveURL(`${origin}/?board=${boardId}`);
    await outsider.goto(link);
    await expect(button(outsider, 'Entrer en visiteur')).toBeVisible();
    // Ce compte n’a pas d’accès : la page le dit, propose son nom en visiteur, et de demander un accès (K4).
    await expect(outsider.getByRole('link', { name: 'Entrer avec mon compte', exact: true })).toHaveCount(0);
    await expect(outsider.getByLabel('Votre nom (facultatif)')).toHaveValue('Max Dehors');
    const ask = outsider.getByRole('link', { name: 'demandez un accès', exact: true });
    // Rendue par le navigateur, l’entrée garde le lien ; et un nom vidé exprès le reste.
    const shy = await outsider.context().newPage();
    await shy.goto(link);
    const given = page => page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })));
    await expect(button(shy, 'Entrer en visiteur')).toBeVisible();
    await given(shy);
    await expect(button(shy, 'Entrer en visiteur')).toBeVisible();
    await shy.getByLabel('Votre nom (facultatif)').fill('');
    await shy.getByRole('link', { name: 'demandez un accès', exact: true }).click();
    await expect(shy.getByRole('heading', { name: 'Demander un accès', exact: true })).toBeVisible();
    await shy.goBack();
    await expect(shy.getByLabel('Votre nom (facultatif)')).toHaveValue('');
    await expect(ask).toHaveAttribute('href', `/?board=${boardId}`);
    expect((await outsider.request.get(`/api/boards/${boardId}`)).status()).toBe(404);
    // Revenir en arrière retrouve le lien, qui marche encore (K73).
    await ask.click();
    await expect(outsider.getByRole('heading', { name: 'Demander un accès', exact: true })).toBeVisible();
    // Sur un poste partagé, le lien gardé pour ce retour ne survit pas à une déconnexion.
    const shared = await outsider.context().newPage();
    await shared.goto(link);
    await shared.getByRole('link', { name: 'demandez un accès', exact: true }).click();
    await button(shared, 'Mes tableaux').click();
    await outsider.goBack();
    await button(outsider, 'Entrer en visiteur').click();
    await expect(outsider.getByText('En direct', { exact: true })).toBeAttached();
    // Rechargée, la visite reste ouverte : le lien gardé pour le retour n’y revient pas.
    await outsider.reload();
    await expect(outsider.getByText('En direct', { exact: true })).toBeAttached();
    await chooseAccountCommand(shared, 'Se déconnecter');
    await expect(button(shared, 'Se connecter')).toBeVisible();
    await given(shy);
    await expect(shy.getByRole('alert')).toContainText('Rouvrez celui que vous avez reçu.');
    await outsider.request.delete('/api/visitors/session', { headers: { Origin: origin } });
    for (let step = 0; step < 4 && new URL(shared.url()).pathname !== '/visiteur'; step++) await shared.goBack();
    await expect(shared).toHaveURL(`${origin}/visiteur`);
    await expect(shared.getByRole('heading', { level: 1 })).toHaveText('Visite indisponible');
    await expect(shared.getByRole('alert')).toContainText('Rouvrez celui que vous avez reçu.');
    await expect(button(shared, 'Entrer en visiteur')).toHaveCount(0);

    // L’accès général couvre ce compte : il rejoint le tableau s’il le demande, et on le lui dit.
    await dialog.getByRole('combobox', { name: 'Accès général', exact: true }).selectOption({ label: 'Toute personne ayant un compte' });
    await expect(dialog.getByText('Accès général modifié.', { exact: true })).toBeVisible();
    const joins = [];
    covered.on('request', request => { if (request.url().endsWith('/general-access')) joins.push(request.method()); });
    await covered.goto(link);
    await expect(button(covered, 'Entrer en visiteur')).toBeVisible();
    await expect(covered.getByText('Connecté : Noa Arrivée.', { exact: false })).toContainText('Votre nom sera visible des membres du tableau.');
    expect(joins).toEqual([]);
    await covered.getByRole('link', { name: 'Entrer avec mon compte', exact: true }).click();
    await expect(covered.locator('#connection-status')).toContainText('En direct');
    await expect(covered.getByText('Vous êtes maintenant membre de ce tableau.', { exact: false })).toBeVisible();

    // Copie refusée par le navigateur : le bon lien s’affiche, à sélectionner.
    await owner.evaluate(() => { window.refuseCopies = true; });
    await button(dialog, 'Lien copié').click();
    await expect(dialog.getByRole('textbox', { name: /^La copie a été refusée/u })).toHaveValue(link);
  }, { generalAccessAccounts: true });
});

test('a visitor link lasts a month at first, up to a year or until a chosen day, and the copied address stays the same', async ({ browser }) => {
  await secureApp(browser, 1, async ([owner]) => {
    await registerByApi(owner, 'Gaël Propriété');
    const boardId = await createBoardByApi(owner, 'Atelier au long cours');
    const dialog = await openSharing(owner, boardId);
    const visitors = dialog.getByRole('region', { name: 'Toute autre personne avec le lien', exact: true });
    await button(dialog, 'Réglages avancés').click();
    const duration = dialog.getByRole('combobox', { name: 'Expiration du lien', exact: true });
    await expect(duration.locator('option:checked')).toHaveText('30 jours');
    await duration.selectOption({ label: '1 an' });
    await button(dialog, 'Retour').click();
    await visitors.getByRole('combobox').selectOption({ label: 'Peut voir' });
    await expect(visitors.getByText(/^Entre sans compte, jusqu’au /u)).toBeVisible();
    const address = await visitorAddress(dialog).inputValue();

    await button(dialog, 'Réglages avancés').click();
    const end = dialog.getByRole('combobox', { name: 'Fin du lien', exact: true });
    await end.selectOption({ label: 'Choisir une date…' });
    const day = new Date(Date.now() + 40 * 86_400_000);
    const value = [day.getFullYear(), String(day.getMonth() + 1).padStart(2, '0'), String(day.getDate()).padStart(2, '0')].join('-');
    await dialog.getByLabel('Dernier jour', { exact: true }).fill(value);
    await button(dialog, 'Enregistrer la durée').click();
    await expect(dialog.getByLabel('Dernier jour', { exact: true })).toHaveCount(0);
    const { link } = await (await owner.request.get(`/api/boards/${boardId}/visitor-link`)).json();
    expect(Date.parse(link.expiresAt)).toBe(new Date(`${value}T23:59:59`).getTime());
    await button(dialog, 'Retour').click();
    expect(await visitorAddress(dialog).inputValue()).toBe(address);
  });
});

test('a visitor link no longer known here is replaced from the copy button, passphrase included', async ({ browser }) => {
  await secureApp(browser, 2, async ([owner, guest]) => {
    await registerByApi(owner, 'Gaël Propriété');
    const boardId = await createBoardByApi(owner, 'Atelier repris');
    const { user } = await (await owner.request.get('/api/auth/me')).json();
    await recordCopies(owner);
    await forgetAddresses(owner);
    let dialog = await openSharing(owner, boardId);
    const created = await owner.request.post(`/api/boards/${boardId}/visitor-link`, { headers: { 'X-Canevif-Account': user.id, Origin: new URL(owner.url()).origin },
      data: { durationHours: 24, role: 'read', passphrase: 'Une première phrase' } });
    expect(created.status()).toBe(201);
    dialog = await openSharing(owner, boardId);
    // Changer son droit demande la même confirmation : sans adresse connue, il se remplace.
    const row = dialog.getByRole('region', { name: 'Toute autre personne avec le lien', exact: true });
    await owner.route(/\/visitor-link\/[\w-]+$/u, route => route.request().method() === 'PATCH'
      ? route.fulfill({ status: 409, json: { error: 'Créez un nouveau lien.', code: 'visitor_link_replacement_required' } }) : route.fallback());
    await row.getByRole('combobox').selectOption({ label: 'Peut modifier' });
    const prompt = row.getByRole('group', { name: 'Créer un nouveau lien visiteur ?', exact: true });
    await button(prompt, 'Annuler').click();
    await expect(prompt).toHaveCount(0);
    await expect(row.getByRole('combobox')).toHaveValue('read');
    await button(dialog, 'Copier le lien').click();
    const lost = dialog.getByRole('group', { name: 'Quel lien copier ?', exact: true });
    await button(lost, 'Créer un nouveau lien').click();
    await expect(lost.getByLabel('Phrase secrète', { exact: true })).toBeFocused();
    await lost.getByLabel('Phrase secrète', { exact: true }).fill('Une seconde phrase');
    await button(lost, 'Créer un nouveau lien').click();
    await expect(lost).toHaveCount(0);
    await expect(button(dialog, 'Copier le lien')).toBeFocused();
    await button(dialog, 'Copier le lien').click();
    await expect(button(dialog, 'Lien copié')).toBeVisible();
    await guest.goto(await owner.evaluate(() => window.copiedLink));
    await button(guest, 'Entrer en visiteur').click();
    await guest.getByLabel('Phrase secrète du lien', { exact: true }).fill('Une seconde phrase');
    await guest.getByLabel('Phrase secrète du lien', { exact: true }).press('Enter');
    await expect(guest.getByTestId('board-canvas')).toBeVisible();
  });
});
