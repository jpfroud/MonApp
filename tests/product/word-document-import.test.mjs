import assert from 'node:assert/strict';
import { test } from 'node:test';
import { boardObjectInput } from '../../server/validation.mjs';
import { decodeBoardDocument } from '../../server/board-document.mjs';
import { projectWordDocument, readWordDocument, wordDocumentFileLimit } from '../../src/word-document-import.ts';
import { wordFixture, wordSample } from '../browser/fixtures/word.mjs';

const namespace = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';

// Node lacks DOMParser. The browser case exercises real XML and OPC package parsing.
const element = (localName, children = [], fields = {}, textContent = '') => ({
  localName, namespaceURI: namespace, children, textContent,
  lastElementChild: children[children.length - 1] ?? null,
  getAttributeNS: (ns, name) => ns === namespace ? fields[name] ?? null : null,
  getElementsByTagNameNS: (ns, name) => children.flatMap(child => [
    ...((ns === '*' || child.namespaceURI === ns) && (name === '*' || name === child.localName) ? [child] : []),
    ...child.getElementsByTagNameNS(ns, name),
  ]),
});
const style = (id, type, children, isDefault) => element('style', children, {
  styleId: id, type, ...(isDefault && { default: '1' }),
});
const catalog = (...styles) => element('styles', styles);
const value = (name, val) => element(name, [], { val });
const run = (...items) => element('r', items);
const p = (...items) => element('p', items);
const t = text => element('t', [], {}, text);
const body = (...items) => element('document', [element('body', items)]);
const plain = text => p(run(t(text)));
const rPr = (...items) => element('rPr', items);
const pPr = (...items) => element('pPr', items);

test('Word projects title, paragraph runs, intertitles and literal whitespace to the pre-existing board document format', () => {
  let index = 0;
  const props = catalog(
    style('Title', 'paragraph', []),
    style('Chapter', 'paragraph', [pPr(value('outlineLvl', '0'))]),
    style('UnusedHidden', 'character', [rPr(element('vanish'))]),
  );
  const { document, text } = projectWordDocument(body(
    p(pPr(value('pStyle', 'Title')), run(t(wordSample.title))),
    p(pPr(value('pStyle', 'Chapter')), run(t(wordSample.heading))),
    p(element('bookmarkStart'), run(t('  Texte <table> & suivi.')),
      run(element('br'), t('Aller'), element('tab'), t('Retour ☀️ '))),
    element('sectPr'),
  ), [props], () => 'block-' + ++index);
  assert.deepEqual(document, { title: wordSample.title, blocks: [
    { id: 'block-1', kind: 'heading', text: wordSample.heading },
    { id: 'block-2', kind: 'paragraph', text: wordSample.paragraph },
  ] });
  assert.deepEqual(decodeBoardDocument(text), document);
  assert.equal(boardObjectInput({ id: 'existing-word-format', type: 'document', text, x: 0, y: 0, w: 405, h: 300 }).text, text);
  assert.doesNotThrow(() => projectWordDocument(body(p(run(rPr(value('vanish', '0')), t('Visible'))))));
});

test('Word refuses hidden text, reachable inherited styles and unverifiable style references', () => {
  const defaultRun = element('docDefaults', [element('rPrDefault', [rPr(element('webHidden'))])]);
  const scope = body(p(run(rPr(value('rStyle', 'Derived')), t('Synthétique'))));
  const inherited = catalog(style('Derived', 'character', [value('basedOn', 'Base')]), style('Base', 'character', [rPr(element('vanish'))]));
  const normal = catalog(style('Derived', 'character', []), style('Base', 'character', []));
  const linked = [
    style('Derived', 'character', [value('link', 'Paragraph')]),
    style('Paragraph', 'paragraph', [value('link', 'Derived')]),
  ];
  assert.doesNotThrow(() => projectWordDocument(scope, [catalog(...linked)]));
  assert.throws(() => projectWordDocument(scope, [catalog(linked[0],
    style('Paragraph', 'paragraph', [value('link', 'Derived'), rPr(element('vanish'))]),
  )]), /masqués/u);
  assert.throws(() => projectWordDocument(scope, [inherited]), /masqués/u);
  assert.throws(() => projectWordDocument(scope, [normal, inherited]), /masqués/u);
  assert.throws(() => projectWordDocument(scope), /style.*vérifié/u);
  assert.throws(() => projectWordDocument(scope, [catalog(style('Derived', 'character', [value('basedOn', 'Derived')]))]), /style.*vérifié/u);
  assert.throws(() => projectWordDocument(body(plain('Synthétique')), [catalog(defaultRun)]), /masqués/u);
  assert.throws(() => projectWordDocument(body(plain('Synthétique')), [catalog(style('Normal', 'paragraph', [rPr(element('webHidden'))], true))]), /masqués/u);
  assert.throws(() => projectWordDocument(body(p(run(rPr(element('vanish')), t('Synthétique'))))), /masqués/u);
});

test('Word declines unsupported structure and documents beyond the existing payload limits', () => {
  for (const unsupported of [
    element('tbl', [plain('Synthétique')]),
    p(element('ins', [run(t('Synthétique'))])),
    p(run(element('instrText', [], {}, 'Champ synthétique'))),
    p(run(element('drawing', [t('Synthétique')]))),
    p(pPr(element('numPr')), run(t('Synthétique'))),
  ]) assert.throws(() => projectWordDocument(body(unsupported)), /non pris en charge/u);
  const mergedParagraphMark = p(pPr(rPr(element('del'))), run(t('Première partie')));
  assert.throws(() => projectWordDocument(body(mergedParagraphMark, plain('Seconde partie'))), /non pris en charge/u);
  assert.throws(() => projectWordDocument(body(plain('  '))), /vide/u);
  assert.doesNotThrow(() => projectWordDocument(body(...Array.from({ length: 64 }, () => plain('a')))));
  assert.throws(() => projectWordDocument(body(...Array.from({ length: 65 }, () => plain('a')))), /64 blocs/u);
  assert.throws(() => projectWordDocument(body(...Array.from({ length: 5 }, () => plain('X'.repeat(1650))))), /contenu total/u);
  assert.throws(() => projectWordDocument(body(plain('😀'.repeat(1001)))), /2[ ]?000 caractères/u);
});

test('Word checks the binary size, ZIP integrity, active package parts and cancellation before XML parsing', async () => {
  const signal = () => new AbortController().signal;
  await assert.rejects(readWordDocument(new Uint8Array(wordDocumentFileLimit + 1), signal()), /2 Mio/u);
  await assert.rejects(readWordDocument(wordFixture({ activePart: true }), signal()), /macro/u);
  await assert.rejects(readWordDocument(wordFixture().subarray(0, -4), signal()), /incomplet ou invalide/u);
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(readWordDocument(wordFixture(), controller.signal), { name: 'AbortError' });
});
