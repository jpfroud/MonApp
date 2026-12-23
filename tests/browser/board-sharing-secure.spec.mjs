import { expect, test } from '@playwright/test';
import { certificates, secureApp } from './secure-app.mjs';
import { createBoardByApi, registerByApi } from './support.mjs';

const button = (scope, name) => scope.getByRole('button', { name, exact: true });

test.use({ trace: 'off', screenshot: 'off' });
test.skip(!certificates, 'Requires the short-lived loopback HTTPS fixture certificates.');

async function openSharing(page, boardId) {
  await page.goto(`/?board=${boardId}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await page.locator('#share-board').click();
  return page.getByRole('dialog', { name: 'Partager le tableau', exact: true });
}

test('on a secure instance an address prepares a single-use invitation with its message, then its right changes in place', async ({ browser }) => {
  await secureApp(browser, 3, async ([owner, guest, late]) => {
    await Promise.all([registerByApi(owner, 'Gaël Propriété'), registerByApi(guest, 'Inès Terrain'), registerByApi(late, 'Jo Retard')]);
    const boardId = await createBoardByApi(owner, 'Atelier & « suite »');
    const dialog = await openSharing(owner, boardId);
    const invite = dialog.getByRole('region', { name: 'Inviter des personnes', exact: true });
    await button(invite, 'Ajouter un message').click();
    await invite.getByLabel('Message de l’invitation').fill('À demain,\nmerci.');
    await invite.getByLabel('Adresse e-mail').fill('ines@example.test, jo@example.test');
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
    await expect(dialog.getByRole('region', { name: /^Personnes ayant accès/u }).getByRole('listitem')).toHaveCount(1);

    await guest.goto(address);
    await expect(guest.locator('#connection-status')).toContainText('En direct');
    await late.goto(address);
    await expect(late.getByText('Cette invitation a expiré ou a déjà été utilisée.')).toBeVisible();

    const right = dialog.getByRole('combobox', { name: 'Droit de Inès Terrain', exact: true });
    await expect(right).toHaveValue('commenter');
    await right.selectOption({ label: 'Peut modifier' });
    await expect(dialog.getByText('Droit de Inès Terrain modifié.', { exact: true })).toBeVisible();
    await expect(guest.getByRole('button', { name: 'Post-it (N)', exact: true })).toBeEnabled();

    // L’invitation a déjà servi : en préparer une autre ne change pas le droit déjà donné, et la fenêtre le dit.
    await invite.getByLabel('Adresse e-mail').fill('ines@example.test');
    await invite.getByLabel('Rôle', { exact: true }).selectOption({ label: 'Peut voir' });
    await button(invite, 'Inviter').click();
    await expect(invite.getByText('L’invitation précédente de ines@example.test avait déjà servi ou expiré. Si cette personne est déjà dans la liste, changez son droit ci-dessous.', { exact: true })).toBeVisible();
    await expect(right).toHaveValue('editor');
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
    await invite.getByLabel('Durée du lien').selectOption({ label: '7 jours' });
    const forgotten = await send('Peut commenter');
    await button(dialog, 'Terminé').click();
    await owner.locator('#share-board').click();
    await expect(mail).toBeVisible();
    // Page rechargée : seuls le droit et l’échéance sont connus du serveur.
    await openSharing(owner, boardId);
    await expect(prepared.getByText('Lien d’invitation', { exact: true })).toBeVisible();
    await expect(mail).toHaveCount(0);
    await dialog.getByText('Réglages avancés', { exact: true }).click();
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
    const address = anyone.getByRole('textbox', { name: 'Lien de lecture seule', exact: true });
    const link = async () => (await (await owner.request.get(`/api/boards/${boardId}/visitor-link`, {
      headers: { 'X-MonApp-Account': (await (await owner.request.get('/api/auth/me')).json()).user.id } })).json()).link;
    await expect(access).toBeEnabled();
    // Une flèche sur la liste fermée ne fait que préparer le choix, ou ouvre la liste selon le système.
    await access.focus();
    await access.press('ArrowDown');
    await access.press('Escape');
    await expect(access).toHaveValue('none');
    await expect(access).toBeFocused();
    await expect(dialog).toBeVisible();
    expect(await link()).toBeNull();

    await dialog.getByText('Réglages avancés', { exact: true }).click();
    const settings = dialog.getByRole('region', { name: 'Réglages du lien visiteur', exact: true });
    const secret = settings.getByLabel('Phrase secrète', { exact: true });
    await settings.getByRole('checkbox', { name: 'Protéger par une phrase secrète', exact: true }).check();
    await secret.fill('Une phrase de recette');
    await access.selectOption({ label: 'Peut voir' });
    await expect(address).toHaveValue(/#visiteur=/u);
    expect((await link()).protected).toBe(true);

    // Le lien retiré, le suivant reste protégé : rouvrir l’accès ne perd pas la phrase secrète en silence.
    await access.selectOption({ label: 'Aucun accès' });
    await expect(anyone.getByText('Lien retiré.', { exact: true })).toBeVisible();
    await expect(anyone.getByText(/Le prochain lien demandera une phrase secrète\.$/u)).toBeVisible();
    await dialog.getByText('Réglages avancés', { exact: true }).click();
    await expect(secret).toBeHidden();
    await access.selectOption({ label: 'Peut voir' });
    await expect(anyone.getByRole('alert')).toHaveText(/^Saisissez d’abord la phrase secrète/u);
    await expect(secret).toBeFocused();
    await expect(access).toHaveValue('none');
    expect(await link()).toBeNull();
  });
});

test('anyone with the link gets nothing by default, then the chosen right until the link is replaced or closed', async ({ browser }) => {
  await secureApp(browser, 2, async ([owner, guest]) => {
    await registerByApi(owner, 'Kim Propriété');
    const boardId = await createBoardByApi(owner, 'Atelier ouvert');
    let dialog = await openSharing(owner, boardId);
    const anyone = () => dialog.getByRole('region', { name: 'Toute autre personne avec le lien', exact: true });
    const access = () => anyone().getByRole('combobox');
    const address = name => anyone().getByRole('textbox', { name, exact: true });
    const opens = async url => {
      await guest.goto('about:blank');
      await guest.goto(url);
      await guest.getByRole('button', { name: /^(Entrer en visiteur|Ouvrir en lecture seule)$/u }).click();
    };
    await expect(access()).toHaveValue('none');
    await expect(anyone().getByRole('option')).toHaveText(['Aucun accès', 'Peut voir', 'Peut modifier']);
    await expect(button(dialog, 'Copier le lien')).toBeVisible();
    await expect(button(dialog, 'Copier le lien visiteur')).toHaveCount(0);

    await access().selectOption({ label: 'Peut voir' });
    await expect(address('Lien de lecture seule')).toHaveValue(/\/visiteur#visiteur=[\w-]{43}$/u);
    const first = await address('Lien de lecture seule').inputValue();
    await expect(button(dialog, 'Copier le lien visiteur')).toBeVisible();
    await expect(button(dialog, 'Copier le lien privé')).toBeVisible();
    await opens(first);
    await expect(guest.getByText('Lecture seule', { exact: true })).toBeVisible();

    // L’adresse se retrouve en rouvrant la fenêtre ; après un rechargement, elle n’est plus connue de personne.
    await button(dialog, 'Terminé').click();
    await owner.locator('#share-board').click();
    await expect(address('Lien de lecture seule')).toHaveValue(first);
    dialog = await openSharing(owner, boardId);
    await expect(access()).toHaveValue('read');
    await expect(address('Lien de lecture seule')).toHaveCount(0);
    await expect(anyone().getByText('L’adresse de ce lien n’est affichée qu’à sa création.')).toBeVisible();

    const prompt = anyone().getByRole('group', { name: 'Créer un nouveau lien visiteur ?', exact: true });
    await access().selectOption({ label: 'Peut modifier' });
    await button(prompt, 'Annuler').click();
    await expect(access()).toHaveValue('read');
    await expect(guest.getByText('Lecture seule', { exact: true })).toBeVisible();
    await access().selectOption({ label: 'Peut modifier' });
    await button(prompt, 'Créer un nouveau lien').click();
    await expect(address('Lien de contribution')).toHaveValue(/&contribution=1$/u);
    const second = await address('Lien de contribution').inputValue();
    // Une visite en lecture seule relit son accès toutes les dix secondes.
    await expect(guest.getByRole('heading', { name: 'Visite indisponible', exact: true })).toBeVisible({ timeout: 13_000 });
    await opens(first);
    await expect(guest.getByRole('heading', { name: 'Visite indisponible', exact: true })).toBeVisible();

    await dialog.getByText('Réglages avancés', { exact: true }).click();
    const settings = dialog.getByRole('region', { name: 'Réglages du lien visiteur', exact: true });
    // La durée et la phrase se changent sans nouvelle adresse.
    await settings.getByRole('combobox', { name: 'Fin du lien', exact: true }).selectOption({ label: 'Dans 7 jours' });
    await button(settings, 'Enregistrer la durée').click();
    await expect(anyone().getByText('Durée enregistrée. Le lien reste le même.', { exact: true })).toBeVisible();
    await button(settings, 'Ajouter une phrase secrète').click();
    await settings.getByLabel('Nouvelle phrase secrète', { exact: true }).fill('Une première phrase');
    await button(settings, 'Enregistrer la phrase').click();
    await expect(anyone().getByText(/Phrase secrète demandée\.$/u)).toBeVisible();
    await expect(address('Lien de contribution')).toHaveValue(second);
    await opens(second);
    await guest.getByLabel('Phrase secrète du lien', { exact: true }).fill('Une première phrase');
    await guest.getByLabel('Phrase secrète du lien', { exact: true }).press('Enter');
    await expect(guest.getByTestId('board-canvas')).toBeVisible();

    await button(settings, 'Créer un nouveau lien').click();
    await settings.getByRole('combobox', { name: 'Expiration du lien', exact: true }).selectOption({ label: '1 heure' });
    await expect(settings.getByRole('checkbox', { name: 'Protéger par une phrase secrète', exact: true })).toBeChecked();
    const renewal = settings.getByRole('group', { name: 'Créer un nouveau lien visiteur ?', exact: true });
    await renewal.getByLabel('Phrase secrète', { exact: true }).fill('trop court');
    await button(renewal, 'Créer un nouveau lien').click();
    await expect(anyone().getByRole('alert')).toHaveText('La phrase secrète doit compter au moins 12 caractères visibles.');
    // Un refus de saisie ne coupe pas le lien en service.
    await guest.reload();
    await expect(guest.getByTestId('board-canvas')).toBeVisible();
    await renewal.getByLabel('Phrase secrète', { exact: true }).fill('Une phrase de recette');
    await button(renewal, 'Créer un nouveau lien').click();
    await expect(anyone().getByText(/Phrase secrète demandée\.$/u)).toBeVisible();
    await expect(address('Lien de contribution')).not.toHaveValue(second);
    await opens(await address('Lien de contribution').inputValue());
    await expect(guest.getByLabel('Phrase secrète du lien', { exact: true })).toBeVisible();

    await access().selectOption({ label: 'Aucun accès' });
    await expect(anyone().getByText('Lien retiré.', { exact: true })).toBeVisible();
    await expect(button(dialog, 'Copier le lien')).toBeVisible();
    await expect(button(dialog, 'Copier le lien visiteur')).toHaveCount(0);
  });
});

test('two tabs replacing one link: the second says the old link is gone, creates nothing, then shows the link in service', async ({ browser }) => {
  await secureApp(browser, 2, async ([owner, guest]) => {
    await registerByApi(owner, 'Kim Propriété');
    const boardId = await createBoardByApi(owner, 'Atelier à deux onglets');
    const anyone = dialog => dialog.getByRole('region', { name: 'Toute autre personne avec le lien', exact: true });
    const replace = async (dialog, right) => {
      await anyone(dialog).getByRole('combobox').selectOption({ label: right });
      await button(anyone(dialog).getByRole('group', { name: 'Créer un nouveau lien visiteur ?', exact: true }), 'Créer un nouveau lien').click();
    };
    const first = await openSharing(owner, boardId);
    await anyone(first).getByRole('combobox').selectOption({ label: 'Peut voir' });
    await expect(anyone(first).getByRole('textbox', { name: 'Lien de lecture seule', exact: true })).toHaveValue(/#visiteur=/u);
    const tab = await owner.context().newPage();
    const second = await openSharing(tab, boardId);
    await expect(anyone(second).getByRole('combobox')).toHaveValue('read');

    await replace(first, 'Peut modifier');
    const address = anyone(first).getByRole('textbox', { name: 'Lien de contribution', exact: true });
    await expect(address).toHaveValue(/&contribution=1$/u);
    await replace(second, 'Peut modifier');
    await expect(anyone(second).getByRole('alert')).toHaveText('L’ancien lien est retiré ; le nouveau n’a pas pu être créé. Ce tableau a déjà un lien visiteur actif.');
    await expect(anyone(second).getByRole('textbox')).toHaveCount(0);
    await button(anyone(second), 'Actualiser le lien visiteur').click();
    await expect(anyone(second).getByRole('combobox')).toHaveValue('contribute');
    await expect(anyone(second).getByRole('alert')).toHaveCount(0);

    // Le lien créé par le premier onglet reste en service.
    await guest.goto(await address.inputValue());
    await guest.getByRole('button', { name: 'Entrer en visiteur', exact: true }).click();
    await expect(guest.getByTestId('board-canvas')).toBeVisible();
  });
});
