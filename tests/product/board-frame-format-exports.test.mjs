import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { test } from 'node:test';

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
const { renderSelectedFramesPdf } = await import('../../src/board-pdf.ts');
const { renderBoardSvg } = await import('../../src/board-svg.ts');
hook.deregister();

// A valid 8 × 5 JPEG used to isolate the page selection and PDF writer from Canvas.
const jpegTables = '/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAMCAgMCAgMDAwMEAwMEBQgFBQQEBQoHBwYIDAoMDAsKCwsNDhIQDQ4RDgsLEBYQERMUFRUVDA8XGBYUGBIUFRT/2wBDAQMEBAUEBQkFBQkUDQsNFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBT/wAARCAAFAAgDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwD';
const jpeg = new Blob([Buffer.from(jpegTables + 'xqiiivuz+VD//2Q==', 'base64')], { type: 'image/jpeg' });
const frame = { type: 'frame', id: 'ancestor', x: 120, y: 220, w: 300, h: 200, text: 'Cadre ancêtre' };
const nested = { type: 'frame', id: 'nested', x: 141, y: 245, w: 150, h: 166, text: 'Cadre imbriqué', frameParentId: frame.id };
const shape = { type: 'rect', id: 'anchor-in-branch', x: 161, y: 283, w: 58, h: 52, text: 'Vert', frameParentId: nested.id };
const externalAnchor = { type: 'rect', id: 'anchor-external', x: 680, y: 316, w: 100, h: 60, text: 'Extérieur' };
const connector = { type: 'connector', id: 'connector', x: 143, y: 255, w: 20, h: 10, frameParentId: nested.id,
  fromId: shape.id, toId: externalAnchor.id, lineEndArrow: 'none', stroke: '#10233a' };
const canonicalCard = { type: 'card', id: 'primary-card', x: 480, y: 355, w: 150, h: 95, text: 'Miroir' };
const mirror = { type: 'card', id: 'child-mirror', x: 172, y: 339, w: 106, h: 65, frameParentId: nested.id, cardMirrorOf: canonicalCard.id };
const independentFrame = { type: 'frame', id: 'independent', x: 140, y: 241, w: 105, h: 102, text: 'Autre cadre' };
const overlapping = { type: 'rect', id: 'front-outside', x: 143, y: 244, w: 155, h: 167, layer: 50, fill: '#c81e89', text: 'Intrus' };
const scene = [frame, nested, shape, externalAnchor, connector, canonicalCard, mirror, independentFrame, overlapping];
const branch = [nested, shape, connector, mirror];
const bounds = ({ x, y, w, h }) => ({ x, y, w, h });

/** Texte d'un export sans ses retours à la ligne : une petite forme peut couper un mot long. */
const readableSvg = async svg => (await svg.text()).replace(/<\/tspan><tspan[^>]*>/gu, '');

async function pdfSizes(pdf) {
  assert.equal(pdf.type, 'application/pdf');
  const contents = Buffer.from(await pdf.arrayBuffer()).toString('latin1');
  assert.match(contents, /^%PDF-/u);
  assert.match(contents, /%%EOF\s*$/u);
  assert.doesNotMatch(contents, /\/Annots\b/u);
  return [...contents.matchAll(/\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/gu)].map(([, w, h]) => [Number(w), Number(h)]);
}

test('explicit frame PDF selection uses each branch, accepts nested frames, and keeps the incoming page order', async () => {
  const calls = [];
  const pdf = await renderSelectedFramesPdf(scene, [{ id: 'deleted' }, { ...nested, x: 900 }, shape, frame, nested], async (visible, area, referenceScene) => {
    calls.push({ visible, area: bounds(area) });
    assert.equal(referenceScene, scene);
    return { image: jpeg, width: area.w, height: area.h };
  });
  assert.deepEqual(calls, [
    { visible: branch, area: bounds(nested) },
    { visible: [frame, ...branch], area: bounds(frame) },
  ]);
  assert.deepEqual(await pdfSizes(pdf), [[112.5, 124.5], [225, 150]]);
});

test('explicit frame PDF selection rejects a selection without usable frames and stops before more than 30 pages', async () => {
  const render = async () => assert.fail('An invalid selection rendered a PDF page');
  await assert.rejects(renderSelectedFramesPdf(scene, [{ id: 'deleted' }, shape], render), /cadre.*PDF/iu);
  const frames = Array.from({ length: 31 }, (_, index) => ({ ...frame, id: `frame-${index}` }));
  await assert.rejects(renderSelectedFramesPdf(frames, frames, render), /30 cadres/iu);
});

test('fixed SVG viewBox clips to one branch and resolves external endpoints and mirrored labels', async () => {
  const svg = renderBoardSvg(branch, { area: bounds(nested), referenceScene: scene });
  assert.equal(svg.type, 'image/svg+xml');
  const text = await readableSvg(svg);
  assert.match(text, /width="150" height="166" viewBox="141 245 150 166"/u);
  assert.match(text, /d="M 190 309 L 730 346"[^>]*stroke="#10233a"/u);
  assert.equal((text.match(/Miroir/gu) ?? []).length, 1);
  assert.match(text, />Vert</u);
  assert.doesNotMatch(text, /Cadre ancêtre|Extérieur|Autre cadre|Intrus|#c81e89/u);

  const full = await readableSvg(renderBoardSvg(scene));
  assert.match(full, /Extérieur/u);
  assert.match(full, /Intrus/u);
  assert.match(full, /#c81e89/u);
  assert.doesNotMatch(full, /viewBox="141 245 150 166"/u);
});
