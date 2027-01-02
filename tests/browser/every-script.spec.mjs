// Écrire dans une langue sans espaces ou au clavier composé : mention, mot abandonné, recherche.
import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { openPlan, planBoard } from './planned-board.mjs';
import { chooseOutlineAction, grantByApi, openAtStartView, registerByApi } from './support.mjs';

const note = (text, x) => ({ id: randomUUID(), type: 'sticky', text, x, y: -100, w: 200, h: 200, color: '#fff1aa' });
async function board(page, objects) {
  const created = await page.request.post('/api/boards/import', { data: { name: '会议', objects } });
  expect(created.status(), await created.text()).toBe(201);
  return (await created.json()).board.id;
}

test('a mention in the middle of a Chinese sentence opens the list, and never eats the end of the sentence', async ({ page, browser, baseURL }) => {
  const guest = await browser.newContext({ baseURL });
  try {
    const reader = await registerByApi(await guest.newPage(), '王芳');
    await registerByApi(page, '李雷');
    const id = await board(page, [note('会议', 0)]);
    await grantByApi(page, id, reader, 'editor');
    await openAtStartView(page, id);
    await page.getByRole('button', { name: 'Commentaires', exact: true }).click();
    const editor = page.getByRole('textbox', { name: 'Commentaire', exact: true }), suggestions = page.getByRole('listbox', { name: 'Suggestions de mention' });
    await editor.fill('请看一下');
    await editor.evaluate(field => field.setSelectionRange(1, 1));
    await page.keyboard.insertText('@王');
    await expect(suggestions.getByRole('option')).toHaveText([/王芳/u]);
    await page.keyboard.press('Enter');
    await expect(editor).toHaveValue('请@王芳 看一下');
    await editor.fill('ana@王');
    await expect(suggestions).toHaveCount(0);
  } finally { await guest.close(); }
});

test('Escape gives up the word being composed, not the title around it', async ({ page }) => {
  await registerByApi(page, 'Aiko');
  const area = { ...note('会議', -200), type: 'frame', w: 400, h: 300 };
  const id = await board(page, [area]);
  await planBoard(page, id, [{ id: area.id, type: 'frame' }]);
  const plan = await openPlan(page, id);
  await chooseOutlineAction(plan, '会議', 'Renommer');
  const field = plan.getByRole('textbox', { name: 'Titre de l’étape' });
  await field.fill('全体会議');
  // Un vrai clavier composé ne se commande pas ici : la touche est celle qu’annonce le navigateur pendant la composition.
  const escape = isComposing => field.evaluate((input, isComposing) => input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', isComposing, bubbles: true, cancelable: true })), isComposing);
  await escape(true);
  await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
  await expect(field).toHaveValue('全体会議');
  await escape(false);
  await expect(field).toHaveCount(0);
});

test('the home search finds a word inside a Chinese note, and a Vietnamese name typed without accents', async ({ page }) => {
  await registerByApi(page, 'Linh');
  await board(page, [note('请把会议记录发给所有人', -300), note('Hẹn gặp ở Đà Nẵng', 0)]);
  await page.goto('/');
  for (const [query, found] of [['记录', '请把会议记录发给所有人'], ['da nang', 'Hẹn gặp ở Đà Nẵng']]) {
    const search = page.getByRole('combobox', { name: 'Rechercher un tableau', exact: true });
    await search.fill(query);
    await search.press('Enter');
    await expect(page.getByRole('main').getByText(found)).toBeVisible();
  }
});
