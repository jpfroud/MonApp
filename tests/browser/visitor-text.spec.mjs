import { expect, test } from '@playwright/test';
import { canvasStage, enterVisit, newId, visitorBoard, visitorCertificates } from './visitor-board.mjs';

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const editor = page => page.getByTestId('canvas-text-editor');
const sticky = (text, x, extra) => ({ id: newId(), type: 'sticky', text, x, y: -80, w: 160, h: 160, color: '#fff1a5', ...extra });
const label = (basis, runs, extra) => ({ version: 1, label: { basis, runs, ...extra } });
test.use({ actionTimeout: 10_000, trace: 'off', screenshot: 'off' });
test.skip(!visitorCertificates, 'Requires the short-lived loopback HTTPS fixture certificates.');

async function visit(browser, options, run) {
  const board = await visitorBoard(browser, options);
  try {
    const { address } = await board.link(options.link);
    const guest = await board.open(options.context);
    const writes = board.watchWrites(guest);
    const received = [];
    guest.on('response', async response => {
      if (new URL(response.url()).pathname.startsWith('/api/')) received.push(await response.text().catch(() => ''));
    });
    guest.on('websocket', socket => socket.on('framereceived', ({ payload }) => received.push(String(payload))));
    await enterVisit(guest, address, { name: 'Ana' });
    if (options.link?.role !== 'read') await expect(guest.getByText('En direct', { exact: true })).toBeAttached();
    const read = async id => {
      const { text = '', textAlign } = (await board.scene()).objects.find(entry => entry.id === id);
      return { text, textAlign, label: board.savedLabel(id) };
    };
    await run({ board, guest, writes, received, read, stage: await canvasStage(guest) });
  } finally { await board.close(); }
}

test('a guest formats a passage, a list and the whole note, then undoes one gesture at a time', async ({ browser }) => {
  const note = sticky('Trois idées fortes', -80);
  await visit(browser, { objects: [note] }, async ({ guest, read, stage }) => {
    await stage.dblclick(0, 0);
    await expect(editor(guest)).toBeFocused();
    await guest.keyboard.press('Home');
    await guest.keyboard.press('Control+Home');
    await guest.keyboard.press('Control+Shift+ArrowRight');
    await guest.keyboard.press('Control+b');
    await guest.keyboard.press('Control+Enter');
    await expect.poll(async () => (await read(note.id)).label?.runs.map(({ start, bold }) => [start, bold])).toEqual([[0, true]]);
    const passage = await read(note.id);
    expect(passage.text).toBe('Trois idées fortes');
    expect(passage.label.runs[0].end).toBeLessThan(passage.text.length);

    await button(guest, 'Format du texte').click();
    const panel = guest.getByRole('group', { name: 'Format du texte', exact: true });
    await button(panel, 'Liste à puces').click();
    await expect.poll(async () => (await read(note.id)).label.list).toEqual([{ start: 0, kind: 'bullet', depth: 1 }]);
    await button(panel, 'Souligner').click();
    await expect.poll(async () => (await read(note.id)).label.runs.every(({ underline }) => underline)).toBe(true);
    const listed = await read(note.id);
    await guest.keyboard.press('Escape');
    await button(guest, 'Alignement du texte').click();
    await guest.getByRole('menu', { name: 'Alignement du texte', exact: true }).getByRole('menuitemradio', { name: 'Aligner le texte à droite', exact: true }).click();
    await expect.poll(async () => (await read(note.id)).textAlign).toBe('right');

    await stage.canvas.press('Control+z');
    await expect.poll(() => read(note.id)).toEqual(listed);
    await stage.canvas.press('Control+z');
    await stage.canvas.press('Control+z');
    await expect.poll(() => read(note.id)).toEqual(passage);
    await stage.canvas.press('Control+z');
    await expect.poll(async () => (await read(note.id)).label).toBeNull();
    for (const _ of [1, 2, 3, 4]) await stage.canvas.press('Control+Shift+z');
    await expect.poll(() => read(note.id)).toEqual({ ...listed, textAlign: 'right' });
  });
});

test('a linked passage stays readable, its destination never reaches the guest, and its text is closed', async ({ browser }) => {
  const destination = 'https://interne.example.test/dossier-reserve';
  const linked = sticky('Voir le dossier', -80);
  const text = { ...sticky('Texte libre', 200), type: 'text', w: 320, h: 48 };
  await visit(browser, { objects: [linked, text], textFormats: [
    { objectId: linked.id, format: label(linked.text, [{ start: 0, end: 4, bold: true }, { start: 5, end: 15, link: destination }]) },
    { objectId: text.id, format: label(text.text, [{ start: 0, end: 5, italic: true }]) },
  ] }, async ({ board, guest, received, read, stage, writes }) => {
    const before = await board.scene();
    await stage.click(0, 0);
    await expect(button(guest, 'Couleur du post-it')).toBeVisible();
    // Le champ s’ouvre pour lire, copier et mettre en forme ; il ne se laisse pas réécrire.
    await stage.dblclick(0, 0);
    await expect(editor(guest)).toBeFocused();
    await expect(editor(guest)).not.toBeEditable();
    await guest.keyboard.press('Control+End');
    await guest.keyboard.type(' modifié');
    await expect(editor(guest)).toHaveValue('Voir le dossier');
    await guest.keyboard.press('Control+Enter');
    // Un seul onglet, aucune navigation : cliquer sur le passage n’ouvre rien et n’apprend rien.
    expect(guest.context().pages()).toHaveLength(1);
    expect(await guest.content()).not.toContain('interne.example.test');
    expect(received.join('\n')).toContain('Voir le dossier');
    expect(received.join('\n')).not.toContain('interne.example.test');
    expect(writes).toEqual([]);
    const { revision } = await board.scene();
    expect(revision).toBe(before.revision);
    await stage.canvas.press('Escape');
    await stage.click(0, 0);
    await button(guest, 'Couleur du post-it').click();
    await button(guest.getByRole('group', { name: 'Couleur du post-it', exact: true }), 'Appliquer la couleur Menthe').click();
    await expect.poll(async () => (await board.scene()).objects.find(({ id }) => id === linked.id).fill).toBe('#bde9e1');
    await stage.click(-300, 200);
    await stage.click(0, 0);
    await button(guest, 'Gras').click();
    await expect.poll(async () => (await read(linked.id)).label.runs.every(({ bold }) => bold)).toBe(true);
    expect((await read(linked.id)).label.runs).toContainEqual({ start: 5, end: 15, bold: true, link: destination });
    expect(received.join('\n')).not.toContain('interne.example.test');

    // Un autre texte mis en forme reste ouvert : son style existant est gardé.
    await stage.dblclick(300, -60);
    await expect(editor(guest)).toBeFocused();
    await guest.keyboard.press('Control+End');
    await guest.keyboard.insertText(' suivi');
    await guest.keyboard.press('Control+Enter');
    await expect.poll(async () => (await read(text.id)).text).toBe('Texte libre suivi');
    expect((await read(text.id)).label.runs).toEqual([{ start: 0, end: 5, italic: true }]);
  });
});

test('free text grows with what the guest types, and its height is saved in the same step', async ({ browser }) => {
  await visit(browser, {}, async ({ board, guest, stage, writes }) => {
    await stage.click(-420, -200);
    await guest.keyboard.press('t');
    await stage.click(-300, -120);
    await expect(editor(guest)).toBeFocused();
    await guest.keyboard.type('Un texte assez long pour passer plusieurs fois à la ligne dans sa zone');
    await guest.keyboard.press('Control+Enter');
    await expect.poll(async () => (await board.scene()).objects[0]?.text).toMatch(/^Un texte assez long/u);
    const [text] = (await board.scene()).objects;
    expect(text.h).toBeGreaterThan(48);
    // Création vide, puis texte et hauteur ensemble : deux gestes, donc deux annulations.
    await expect.poll(() => writes.map(({ operations }) => operations.length)).toEqual([1, 1]);
    await stage.canvas.press('Control+z');
    await expect.poll(async () => { const [{ text: typed = '', h }] = (await board.scene()).objects; return [typed, h < text.h]; }).toEqual(['', true]);
    await stage.canvas.press('Control+z');
    await expect.poll(async () => (await board.scene()).objects).toEqual([]);
    await stage.canvas.press('Control+Shift+z');
    await stage.canvas.press('Control+Shift+z');
    await expect.poll(async () => (await board.scene()).objects).toEqual([text]);
  });
});

test('size, style and colour apply to the whole text from the bar and from the keyboard', async ({ browser }) => {
  const note = sticky('Décision', -80);
  await visit(browser, { objects: [note] }, async ({ board, guest, stage }) => {
    const current = async () => (await board.scene()).objects[0];
    await stage.click(0, 0);
    await button(guest, 'Augmenter la taille du texte').click();
    await expect.poll(async () => (await current()).fontSize).toBeGreaterThan(8);
    const { fontSize } = await current();
    await button(guest, 'Réduire la taille du texte').click();
    await expect.poll(async () => (await current()).fontSize).toBeLessThan(fontSize);
    await button(guest, 'Gras').click();
    await expect(button(guest, 'Gras')).toHaveAttribute('aria-pressed', 'true');
    await button(guest, 'Format du texte').click();
    const panel = guest.getByRole('group', { name: 'Format du texte', exact: true });
    await button(panel, 'Italique').click();
    await expect.poll(async () => { const { fontWeight, fontStyle } = await current(); return [fontWeight, fontStyle]; }).toEqual(['bold', 'italic']);
    await panel.getByRole('group', { name: 'Couleur du texte', exact: true }).getByRole('button').nth(3).click();
    await expect.poll(async () => (await current()).textColor ?? null).not.toBeNull();
    const styled = await current();
    await guest.keyboard.press('Escape');
    await stage.canvas.press('Control+z');
    await expect.poll(async () => (await current()).textColor ?? null).toBeNull();
    await stage.canvas.press('Control+Shift+z');
    await expect.poll(current).toEqual(styled);
  });
});

test('a formatted text survives a lost reply, and undoing inside the field never leaves it', async ({ browser }) => {
  const note = sticky('Texte initial', -80);
  await visit(browser, { objects: [note] }, async ({ board, guest, writes, read, stage }) => {
    await stage.dblclick(0, 0);
    await expect(editor(guest)).toBeFocused();
    await guest.keyboard.press('Control+a');
    await button(guest, 'Gras').click();
    await expect(editor(guest)).toBeFocused();
    await guest.keyboard.press('Control+End');
    await guest.keyboard.insertText(' complété');
    // Un déplacement du curseur sépare deux frappes que certains navigateurs annulent ensemble.
    await guest.keyboard.press('ArrowLeft');
    await guest.keyboard.press('ArrowRight');
    await guest.keyboard.insertText(' deux fois');
    await guest.keyboard.press('Control+z');
    await expect(editor(guest)).toHaveValue('Texte initial complété');
    expect(writes).toEqual([]);

    const lost = board.loseNextReply();
    await guest.keyboard.press('Control+Enter');
    await expect.poll(() => lost.status).toBe(200);
    const retry = button(guest, 'Réessayer l’enregistrement');
    await expect.poll(() => writes.length).toBeGreaterThan(1);
    await expect(editor(guest)).toHaveCount(0);
    await expect(retry).toHaveCount(0);
    expect(new Set(writes.map(command => JSON.stringify(command))).size).toBe(1);
    expect((await board.scene()).revision).toBe(lost.data.revision);
    expect((await read(note.id)).text).toBe('Texte initial complété');
    expect((await read(note.id)).label.runs[0]).toMatchObject({ start: 0, bold: true });

    // Rouvrir aussitôt montre le texte enregistré ; quitter sans rien changer n’écrit rien.
    const count = writes.length;
    await stage.dblclick(0, 0);
    await expect(editor(guest)).toHaveValue('Texte initial complété');
    await guest.keyboard.press('Escape');
    await expect(editor(guest)).toHaveCount(0);
    await expect.poll(() => writes.length).toBe(count);
  });
});

test('styling a passage around a link keeps the link, and undoing gives back the exact original', async ({ browser }) => {
  const destination = 'https://interne.example.test/dossier-reserve';
  const linked = sticky('Voir le dossier', -80);
  const original = label(linked.text, [{ start: 5, end: 15, italic: true, link: destination }]);
  await visit(browser, { objects: [linked], textFormats: [{ objectId: linked.id, format: original }] }, async ({ guest, received, read, stage, writes }) => {
    const before = (await read(linked.id)).label;
    await stage.dblclick(0, 0);
    await expect(editor(guest)).toBeFocused();
    await expect(editor(guest)).not.toBeEditable();
    // Rien ne peut s’écrire ici : sans passage choisi, aucun style ne s’applique à une frappe à venir.
    await stage.click(0, 0);
    await expect(button(guest, 'Format du texte')).toHaveAttribute('aria-disabled', 'true');
    await stage.dblclick(-28, -24);
    expect(await editor(guest).evaluate(field => [field.selectionStart, field.selectionEnd])).toEqual([0, 4]);
    await button(guest, 'Format du texte').click();
    const panel = guest.getByRole('group', { name: 'Format du texte', exact: true });
    // Un invité ne pose ni ne retire de lien : aucune commande ne le propose.
    await expect(panel.getByRole('button', { name: /lien/iu })).toHaveCount(0);
    await button(panel, 'Souligner').click();
    // Rien ne part avant la fin de la saisie.
    expect(writes).toEqual([]);
    await guest.keyboard.press('Escape');
    await expect(editor(guest)).toBeFocused();
    await guest.keyboard.press('Control+Enter');
    await expect.poll(async () => (await read(linked.id)).label.runs).toEqual([
      { start: 0, end: 4, underline: true }, { start: 5, end: 15, italic: true, link: destination }]);
    expect(JSON.stringify(writes)).not.toContain('interne.example.test');
    await expect(editor(guest)).toHaveCount(0);
    await stage.canvas.press('Control+z');
    await expect.poll(async () => (await read(linked.id)).label).toEqual(before);
    await stage.canvas.press('Control+Shift+z');
    await expect.poll(async () => (await read(linked.id)).label.runs).toHaveLength(2);
    expect(received.join('\n')).not.toContain('interne.example.test');
  });
});

test('a member who links a passage during the edit keeps the link, and the guest’s words stay available', async ({ browser }) => {
  const destination = 'https://interne.example.test/dossier-reserve';
  const note = sticky('Voir le dossier', -80);
  const plain = label(note.text, [{ start: 0, end: 4, bold: true }]);
  await visit(browser, { objects: [note], textFormats: [{ objectId: note.id, format: plain }] }, async ({ board, guest, received, read, stage }) => {
    await stage.dblclick(0, 0);
    await expect(editor(guest)).toBeFocused();
    await guest.keyboard.press('Control+End');
    await guest.keyboard.insertText(' complet');
    await (await board.member()).format(note.id, plain, label(note.text, [{ start: 0, end: 4, bold: true }, { start: 5, end: 15, link: destination }]));
    await editor(guest).press('Control+Enter');
    // Le champ reste ouvert avec les mots de l’invité et dit pourquoi ; rien n’est écrit par-dessus le lien.
    await expect(guest.getByText('Ce texte contient un lien : seul son style peut changer pendant la visite.', { exact: true })).toBeVisible();
    await expect(editor(guest)).toHaveValue('Voir le dossier complet');
    expect((await read(note.id)).text).toBe('Voir le dossier');
    expect((await read(note.id)).label.runs).toContainEqual({ start: 5, end: 15, link: destination });
    expect(received.join('\n')).not.toContain('interne.example.test');
  });
});

test('the style and the list a member gives a text show at once on the guest’s board', async ({ browser }) => {
  const note = sticky('Trois idées fortes', -80);
  await visit(browser, { objects: [note] }, async ({ board, guest, read, stage }) => {
    const member = await board.member();
    const drawn = () => stage.canvas.screenshot();
    let shown = await drawn();
    let format = null;
    const runs = [{ start: 0, end: 18, color: '#b3261e', underline: true }];
    for (const next of [label(note.text, runs), label(note.text, runs, { list: [{ start: 0, kind: 'bullet', depth: 1 }] })]) {
      await member.format(note.id, format, next);
      await expect.poll(async () => (await drawn()).equals(shown)).toBe(false);
      shown = await drawn();
      format = next;
    }
    await member.write(note.id, { fontSize: 40 });
    await expect.poll(async () => (await drawn()).equals(shown)).toBe(false);
    expect((await read(note.id)).label.list).toEqual([{ start: 0, kind: 'bullet', depth: 1 }]);
    await expect(guest.getByText('En direct', { exact: true })).toBeAttached();
  });
});

test('a read-only guest sees the style and never receives the address of a link', async ({ browser }) => {
  const destination = 'https://interne.example.test/dossier-reserve';
  const linked = { ...sticky('Voir le dossier', -80), linkUrl: destination };
  await visit(browser, { objects: [linked], textFormats: [{ objectId: linked.id, format: label(linked.text, [{ start: 0, end: 4, bold: true }, { start: 5, end: 15, link: destination }]) }],
    link: { role: 'read' } }, async ({ guest, received, stage }) => {
    await expect.poll(() => received.join('\n')).toContain('Voir le dossier');
    expect(received.join('\n')).toContain('"bold":true');
    expect(received.join('\n')).not.toContain('interne.example.test');
    await stage.dblclick(0, 0);
    await expect(editor(guest)).toHaveCount(0);
  });
});

test('un invité colle un texte avec un lien : les mots et le gras se posent sans l’adresse, et une mise en forme trop riche se dit', async ({ browser }) => {
  await visit(browser, { objects: [sticky('Repère', -400)] }, async ({ board, guest, stage }) => {
    const paste = (plain, html) => stage.canvas.evaluate((target, [plain, html]) => {
      target.focus();
      const data = new DataTransfer();
      data.setData('text/plain', plain);
      data.setData('text/html', html);
      const event = new Event('paste', { bubbles: true, cancelable: true });
      Object.defineProperty(event, 'clipboardData', { value: data });
      target.dispatchEvent(event);
    }, [plain, html]);
    const texts = async () => (await board.scene()).objects.filter(({ type }) => type === 'text');
    await paste('Voir le guide\nFin', '<p><b>Voir</b> <a href="https://example.test/guide">le guide</a></p><p>Fin</p>');
    await button(guest, 'Coller en paragraphes').click();
    await expect.poll(async () => (await texts()).map(({ text }) => text).sort()).toEqual(['Fin', 'Voir le guide']);
    const linked = (await texts()).find(({ text }) => text === 'Voir le guide');
    expect(board.savedLabel(linked.id).runs).toEqual([{ start: 0, end: 4, bold: true }]);
    const words = Array.from({ length: 300 }, (_, index) => `m${index}`);
    await paste(`${words.join(' ')}\nSuite`, `<p>${words.map((word, index) => index % 2 ? word : `<b>${word}</b>`).join(' ')}</p><p>Suite</p>`);
    await button(guest, 'Coller en paragraphes').click();
    await expect(guest.getByText('Le texte est collé sans sa mise en forme, trop riche pour cette forme.', { exact: true })).toBeVisible();
    await expect.poll(async () => (await texts()).length).toBe(4);
  });
});
