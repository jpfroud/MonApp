import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { boardObjectInput } from '../../server/validation.mjs';
import { blankBoardDocument, encodeBoardDocument } from '../../server/board-document.mjs';

const sourceDirectory = new URL('../../src/', import.meta.url).href;
const hook = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && context.parentURL?.startsWith(sourceDirectory) && !/\.[cm]?[jt]sx?$/u.test(specifier)) {
      const typescript = new URL(`${specifier}.ts`, context.parentURL);
      if (existsSync(typescript)) return nextResolve(typescript.href, context);
    }
    return nextResolve(specifier, context);
  },
});
const { renderBoardSvg } = await import('../../src/board-svg.ts');
const { restingStyle } = await import('../../src/resting-style.ts');
hook.deregister();

const pixel = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const box = (type, fields) => ({ id: type, type, x: 0, y: 0, w: 220, h: 140, text: 'Étape', ...fields });
const drawn = async object => {
  const svg = await renderBoardSvg([object]).text();
  // Un fond transparent et l’absence de fond s’écrivent différemment, et se voient de la même façon.
  return svg.replaceAll('fill="transparent"', 'fill="none"').replaceAll(/<rect [^>]*fill="none"(?: stroke="transparent" stroke-width="[\d.]+")?\/>/gu, '');
};

test('annuler un premier choix de couleur ou d’alignement laisse l’objet comme avant', async () => {
  for (const object of [box('sticky', { color: '#cbdcfa' }), box('sticky', { fill: '#cbdcfa', shape: 'ellipse' }), box('card'), box('card', { fill: '#eef3ff' }), box('rect'), box('rect', { color: '#d9413b' }),
    box('ellipse'), box('rect', { shape: 'bpmn-task' }), box('rect', { shape: 'bpmn-start' }), box('text'), box('image', { url: pixel }), box('video', { attachmentId: null }), box('document', { text: encodeBoardDocument(blankBoardDocument()) }),
    box('pen', { points: [{ x: 0, y: 0 }, { x: 60, y: 40 }] })]) {
    const before = await drawn(object);
    const resting = restingStyle(object);
    // Un choix de couleur écrit souvent deux champs, que l’annulation rend ensemble.
    const patches = [...Object.entries(resting).map(entry => Object.fromEntries([entry])), { color: resting.color, fill: resting.fill }];
    for (const patch of patches) {
      const kept = Object.fromEntries(Object.entries(patch).map(([field, value]) => [field, object[field] ?? value]));
      const after = { ...object, ...kept };
      boardObjectInput(after);
      assert.equal(await drawn(after), before, `${object.type} ${object.shape ?? ''} ${JSON.stringify(kept)}`);
    }
  }
});

test('une carte blanche rendue à elle-même n’est pas « Menthe »', () => {
  assert.equal(restingStyle(box('card')).fill, '#fff');
  assert.equal(restingStyle(box('rect', { shape: 'bpmn-task' })).textAlign, 'center');
  assert.equal(restingStyle(box('rect')).textAlign, 'left');
});
