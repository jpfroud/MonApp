import assert from 'node:assert/strict';
import test from 'node:test';
import { canevifLink, linkCardAt, linkCardFormat, linkCardText, linkedSentence, readLinkCard, relinkedCardText, withoutSecretLinks } from '../../src/links/link-card.ts';
import { completeWebAddress, pastedWebAddress, splitWebAddresses } from '../../src/links/web-address.ts';
import { prepareExternalBoardPaste } from '../../src/external-board-paste.ts';
import { normalizeEditableLabelFormat } from '../../server/board-rich-text.mjs';
import { boardObjectInput } from '../../server/validation.mjs';

const origin = 'https://canevif.example.test';
const text = href => linkCardText(new URL(href).href, origin);

test('an address typed in a link field is completed, other protocols are refused', () => {
  assert.equal(completeWebAddress(' exemple.fr/video '), 'https://exemple.fr/video');
  assert.equal(completeWebAddress('intranet.societe:8080/a'), 'https://intranet.societe:8080/a');
  assert.equal(completeWebAddress('http://localhost:3000/'), 'http://localhost:3000/');
  for (const refused of ['javascript:alert(1)', 'data:text/html,x', 'JAVASCRIPT:alert(1)//exemple.fr', 'https://a@exemple.fr', 'file:///etc', 'bonjour', 'a b.fr', 'jean@exemple.fr']) {
    assert.equal(completeWebAddress(refused), undefined, refused);
  }
});

test('only a text that clearly is one address becomes a card', () => {
  for (const address of ['https://exemple.fr', 'www.exemple.zz', 'exemple.fr', 'exemple.fr/a?b=c#d', 'été.fr', 'docs.exemple.zz/page']) assert.ok(pastedWebAddress(address), address);
  for (const words of ['notes.md', 'index.ts', 'Bonjour', '3.14', 'fin.Puis', 'https://exemple.fr et la suite', 'javascript:alert(1)']) assert.equal(pastedWebAddress(words), undefined, words);
});

test('a card title comes from the path alone, never from parameters, fragments or tokens', () => {
  assert.equal(text('https://exemple.fr/blog/guide-de-d%C3%A9marrage?jeton=SECRET#SECRET'), 'Guide de démarrage\nexemple.fr');
  assert.equal(text('https://exemple.fr/rapport-2026.pdf'), 'Rapport 2026.pdf\nexemple.fr');
  for (const bare of ['https://exemple.fr/', 'https://exemple.fr/?q=SECRET#SECRET', 'https://exemple.fr/d/1a2B3c4D5e6F7g8H9i0J', 'https://youtu.be/dQw4w9WgXcQ',
    'https://exemple.fr/0f8fad5b-d9cb-469f-a165-70867728950e', 'https://exemple.fr/x7_Kp-2Qz_Lm4-Tr9', 'https://exemple.fr/kjhgfdsqpoiuytrezamlkjhgfdsq',
    'https://exemple.fr/d/abc/edit', 'https://exemple.fr/jean@exemple.fr', 'https://exemple.fr/a%2Fb']) {
    assert.equal(text(bare), new URL(bare).host, bare);
  }
  assert.equal(text('https://exemple.fr/a%E2%80%AEfdp'), 'Afdp\nexemple.fr');
  assert.ok(Array.from(text(`https://exemple.fr/${'mot-'.repeat(60)}`).split('\n')[0]).length <= 80);
  assert.match(text('https://exämple.fr/page'), /\nxn--exmple-cua\.fr$/u);
});

test('Canevif links keep a fixed title and only plain boards open in place', () => {
  const secret = 'JETON-tres-secret';
  for (const href of [`${origin}/#invite=${secret}`, `${origin}/?board=a#invite=${secret}`, `${origin}/v/${secret}`, `${origin}/?board=a&x=${secret}`]) {
    assert.equal(canevifLink(href, origin).kind, 'other');
    assert.equal(text(href), 'Tableau Canevif\ncanevif.example.test');
    assert.equal(linkedSentence(`Voici ${href} merci`, origin).text, 'Voici Tableau Canevif merci');
    const plan = prepareExternalBoardPaste(`${href}\nhttps://exemple.fr`, undefined, origin);
    assert.equal(JSON.stringify({ ...plan, modes: plan.modes.filter(({ kind }) => kind !== 'link-cards') }).includes(secret), false);
  }
  for (const href of [`${origin}/?board=a1`, `${origin}/?board=a1#object=b2`, `${origin}/?board=a1#comment=c3`]) {
    assert.deepEqual(canevifLink(href, origin), { kind: 'board', boardId: 'a1' });
  }
  assert.equal(canevifLink('https://exemple.fr/?board=a1', origin), undefined);
});

test('a card is an ordinary object, recognised by the site of its own link', () => {
  const card = linkCardAt('https://exemple.fr/une-page', origin, { x: 0, y: 0 });
  assert.deepEqual(boardObjectInput(card), card);
  assert.ok(normalizeEditableLabelFormat(linkCardFormat(card.text), card.text));
  assert.deepEqual(readLinkCard(card), { href: 'https://exemple.fr/une-page', title: 'Une page' });
  assert.equal(readLinkCard({ ...card, linkUrl: 'https://autre.example/' }), undefined);
  assert.equal(readLinkCard({ ...card, text: 'Une page' }), undefined);
  assert.equal(relinkedCardText(readLinkCard(card), 'https://autre.example/suite', origin), 'Suite\nautre.example');
  assert.equal(relinkedCardText({ href: 'https://exemple.fr/', title: 'Mon titre' }, 'https://autre.example/suite', origin), 'Mon titre\nautre.example');
  // Une carte vers un tableau a pu naître dans une autre langue.
  for (const title of ['Tableau Canevif', 'Canevif board']) assert.equal(relinkedCardText({ href: `${origin}/?board=a1`, title }, 'https://autre.example/suite', origin), 'Suite\nautre.example');
});

test('several addresses offer cards first; mixed lines keep the previous choices', () => {
  const plan = prepareExternalBoardPaste('https://exemple.fr/a\n\nwww.exemple.org\n', undefined, origin);
  assert.deepEqual(plan.modes[0], { kind: 'link-cards', links: ['https://exemple.fr/a', 'https://www.exemple.org/'] });
  assert.equal(prepareExternalBoardPaste('https://exemple.fr\nune idée', undefined, origin).modes.some(({ kind }) => kind === 'link-cards'), false);
});

test('addresses inside a text are split without the punctuation around them', () => {
  assert.deepEqual(splitWebAddresses('Voir (https://exemple.fr/a_(b)), puis https://exemple.org.'), [
    { text: 'Voir (' }, { text: 'https://exemple.fr/a_(b)', href: 'https://exemple.fr/a_(b)' }, { text: '), puis ' },
    { text: 'https://exemple.org', href: 'https://exemple.org/' }, { text: '.' }]);
  assert.deepEqual(splitWebAddresses('javascript:alert(1)'), [{ text: 'javascript:alert(1)' }]);
});

test('no pasted form keeps an invitation token, with or without its protocol', () => {
  const token = 'JETON-tres-secret';
  const invitation = `${origin}/#invite=${token}`;
  const bare = invitation.replace('https://', '');
  for (const raw of [`Rejoignez-nous :\n${invitation}`, `Rejoignez-nous :\n${bare}, merci`, `Nom\tLien\nAtelier\t${invitation}`, `a\n${invitation.toUpperCase()}`]) {
    assert.equal(JSON.stringify(prepareExternalBoardPaste(raw, undefined, origin)).toLowerCase().includes(token.toLowerCase()), false, raw);
  }
  assert.equal(withoutSecretLinks(`Voir ${bare}.`, origin), 'Voir Tableau Canevif.');
  assert.equal(withoutSecretLinks(`(${origin}/%zz?x=${token})`, origin).includes(token), false);
  assert.equal(linkedSentence(`Voir ${bare} et https://exemple.fr`, origin).text, 'Voir Tableau Canevif et https://exemple.fr');
  for (const kept of [`${origin}/?board=a1`, origin, `${origin}/`, `https://autre-canevif.example.test/#invite=x`, `https://exemple.fr/?u=${origin.slice(8)}`]) {
    assert.equal(withoutSecretLinks(kept, origin), kept);
  }
});
