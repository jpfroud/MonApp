// Manche privée pleine d'images : retour à une image d'avant, manche ouverte, puis révélation par parts coupée deux fois.
//   node scripts/agent/preversion-essais/retour-manche-pleine.mjs <ancienne image> <nouvelle image> <dossier des captures>
import { setTimeout as delay } from 'node:timers/promises';
import { answer, bench, note, sticky } from './banc.mjs';

const [older, newer, out] = process.argv.slice(2);
if (!older || !newer || !out) throw new Error('Usage : retour-manche-pleine.mjs <ancienne image> <nouvelle image> <dossier>');
const check = (label, right, seen = '') => { note(label, right ? 'oui' : `NON ${typeof seen === 'string' ? seen : JSON.stringify(seen)?.slice(0, 400)}`); if (!right) process.exitCode = 1; };
const secret = 'Secret-quartz';
const each = 14;
const seen = 'Objet commun';

await bench({ first: newer, out, names: ['Camille Martin', 'Noa Petit', 'Lou Girard'], objects: [sticky(seen, -500, -300)] }, async bed => {
  const { people: [owner, ...authors], path, serve, call, read, live, kill, open } = bed;
  const round = (who, data) => call(who, data ? 'POST' : 'GET', `${path}/private-workshop`, data);
  const secrets = value => [...JSON.stringify(value).matchAll(/Secret-quartz-(\d+)-/gu)].map(([, n]) => Number(n));
  const published = async () => secrets((await read()).objects.filter(({ type }) => type === 'image'));
  // Tout ce que le tableau rend à une personne, copie et version comprises.
  const received = async (who, label) => {
    const answers = [await live(who)];
    for (const suffix of ['', '/private-workshop', '/history', '/object-history', '/versions', '/presentation-outline', '/presentation-outline/editable-export']) answers.push((await call(who, 'GET', `${path}${suffix}`)).body);
    if (who === owner) {
      const copy = await call(who, 'POST', `${path}/duplicate`, { name: 'Copie' });
      note(`${label} : copie`, answer(copy));
      if (copy.body?.board) answers.push((await call(who, 'GET', `/api/boards/${copy.body.board.id}`)).body);
      const version = await call(who, 'POST', `${path}/versions`, { name: 'Pendant la manche' });
      note(`${label} : version`, answer(version));
      if (version.body?.version) answers.push((await call(who, 'GET', `${path}/versions/${version.body.version.id}`)).body);
    }
    return secrets(answers).length;
  };
  const kept = async (author, noteId) => (await call(author, 'GET', `${path}/private-workshop/${noteId}`)).body;

  note('mode privé lancé', answer(await round(owner, { action: 'start', anonymous: false, allowOthersToClose: false })));
  const roundId = (await round(owner)).body.round.id;
  const total = each * authors.length;
  for (const [turn, author] of authors.entries()) for (let n = 0; n < each; n += 1) {
    const index = turn * each + n;
    const saved = await round(author, { action: 'save-note', roundId, noteId: `n${index}`, text: '', x: n * 340, y: turn * 260,
      object: { type: 'image', w: 320, h: 200, url: `data:image/png;base64,${'ABCD'[index % 4].repeat(500_000)}`, imageAlt: `${secret}-${index}-` } });
    if (saved.status !== 200) throw new Error(`Image refusée : ${answer(saved)}`);
  }
  note('images privées posées', total);
  check('nouvelle : rien chez l’animatrice', !await received(owner, 'nouvelle'));

  await serve(older);
  for (const [who, label] of [[owner, 'l’animatrice'], ...authors.map(author => [author, 'un auteur'])]) check(`ancienne : aucun contenu chez ${label}`, !await received(who, 'ancienne'));
  await open(owner, 'pleine-1-ancienne');
  await open(authors[0], 'pleine-1-ancienne-auteur');
  note('ancienne : post-it privé écrit', answer(await round(authors[0], { action: 'save-note', roundId, noteId: 'ancien', text: 'Écrit sous l’ancienne', x: 0, y: 700 })));
  const [first] = (await round(authors[0])).body.notes;
  note('ancienne : place d’une image lue', { ...first, text: `${first.text.length} caractères` });
  const moved = first.id;
  note('ancienne : son auteur écrit dans cette place', answer(await round(authors[0], { action: 'save-note', roundId, noteId: moved, text: 'Mot ajouté', x: first.x, y: first.y })));

  await serve(newer);
  check('nouvelle : rien chez l’animatrice au retour', !await received(owner, 'nouvelle'));
  const back = (await round(authors[0])).body.notes;
  check('nouvelle : le post-it écrit là-bas est relu', back.some(({ id, text }) => id === 'ancien' && text === 'Écrit sous l’ancienne'), back.map(({ id }) => id));
  const lost = back.find(({ id }) => id === moved);
  note('nouvelle : cette image', lost?.object ? 'toujours une image' : 'devenue un post-it');
  const images = lost?.object ? total : total - 1;
  const other = `n${(Number(moved.slice(1)) + 1) % each}`;
  check('nouvelle : une image intacte revient à son auteur', secrets(await kept(authors[0], other)).length === 1);

  // La révélation, coupée au milieu puis redemandée.
  for (const signal of ['SIGKILL', 'SIGTERM']) {
    const start = (await published()).length;
    const closing = round(owner, { action: 'close', roundId }).then(answer, () => 'liaison coupée');
    while ((await published().catch(() => [])).length < start + 4) await delay(20);
    kill(signal);
    note(`${signal} : réponse à l’animatrice`, await closing);
    await serve(newer);
    const now = await published();
    check(`${signal} : révélation incomplète, sans doublon`, now.length > start && now.length < images && new Set(now).size === now.length, now);
    note(`${signal} : images parues`, `${now.length} sur ${images}`);
    check(`${signal} : la manche reste ouverte`, (await round(owner)).body.round?.id === roundId);
    const copy = secrets([await live(owner), (await round(owner)).body]);
    check(`${signal} : l’animatrice ne voit que les images parues`, copy.every(n => now.includes(n)), copy);
    for (const [turn, author] of authors.entries()) {
      const { notes } = (await round(author)).body;
      const waiting = notes.filter(({ object }) => object).map(({ id }) => Number(id.slice(1)));
      const mine = now.filter(n => Math.floor(n / each) === turn);
      check(`${signal} : l’auteur ${turn + 1} garde le reste, et lui seul`, waiting.every(n => Math.floor(n / each) === turn && !now.includes(n)) && waiting.length + mine.length === each - (turn ? 0 : total - images), waiting);
      if (waiting.length) check(`${signal} : contenu restant lisible par l’auteur ${turn + 1}`, secrets(await kept(author, `n${waiting[0]}`))[0] === waiting[0]);
    }
  }
  note('révélation redemandée', answer(await round(owner, { action: 'close', roundId })));
  const end = await published();
  check('toutes les images parues, une seule fois', end.length === images && new Set(end).size === images, end);
  check('le post-it écrit sous l’ancienne est paru', (await read()).objects.some(({ text }) => text === 'Écrit sous l’ancienne'));
  check('la manche est finie', !(await round(owner)).body.round);
  await open(owner, 'pleine-2-revelee');
});
