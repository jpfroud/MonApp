import { expect, test } from '@playwright/test';
import { enterVisit, phoneContext, visitorBoard, visitorCertificates } from './visitor-board.mjs';

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const shot = async (page, name) => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }); };

test.use({ actionTimeout: 10_000, trace: 'off', screenshot: 'off' });
test.skip(!visitorCertificates, 'Requires the short-lived loopback HTTPS fixture certificates.');

for (const [name, context] of [['1440', undefined], ['390', phoneContext]]) test(`a view-only visitor sees and follows the facilitator once the owner allows it, at ${name} px`, async ({ browser }) => {
  test.setTimeout(90_000);
  const board = await visitorBoard(browser, { objects: [{ id: 'note', type: 'sticky', text: 'Bienvenue', x: -80, y: -80, w: 160, h: 160 }] });
  try {
    const { address } = await board.link({ role: 'read' });
    const { owner } = board;
    await owner.goto(`/?board=${board.boardId}`);
    await expect(owner.locator('#connection-status')).toContainText('En direct');
    const guest = await board.open(context);
    await enterVisit(guest, address);
    const facilitator = button(guest.locator('.board-presence'), 'Lou Atelier');
    await expect(guest.locator('.board-presence')).toBeVisible();
    await expect(facilitator).toHaveCount(0);

    const { draftScope } = await (await owner.request.get(`${board.boardPath}?metadata=1`, { headers: board.headers })).json();
    const saved = await owner.request.patch(`${board.boardPath}/appearance/settings`, { headers: board.headers, data: { animatorsShown: true, expectedVersion: 0, draftScope } });
    expect(saved.status(), await saved.text()).toBe(200);
    await expect(facilitator).toBeVisible();
    await facilitator.click();
    await shot(guest, `visiteur-suivi-${name}`);
    await expect(guest.getByText('Vous suivez Lou Atelier', { exact: true })).toBeVisible();
    // La vue de la propriétaire change celle du visiteur.
    const percent = async page => (await page.locator('.board-bottom').innerText()).match(/\d+ ?%/u)?.[0];
    const before = await percent(guest);
    for (let step = 0; step < 3; step += 1) await button(owner, 'Augmenter le zoom').click();
    await expect.poll(() => percent(guest)).not.toBe(before);
    // Rien de ce visiteur n’arrive à la propriétaire.
    await expect(owner.locator('.board-presence').getByText(/visiteur\)/u)).toHaveCount(0);
  } finally { await board.close(); }
});
