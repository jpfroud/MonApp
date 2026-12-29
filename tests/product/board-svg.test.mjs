import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { encodeBoardChart } from '../../server/board-chart.mjs';
import { encodeBoardDocument } from '../../server/board-document.mjs';
import { iconPaths } from '../../server/icons/library.mjs';
import { libraryIcon } from '../support/icons.mjs';

// Native Node tests resolve the extensionless Vite imports used by the SVG renderer.
const hook = registerHooks({
  resolve(specifier, context, nextResolve) {
    const useSource = specifier === './sticky-appearance' && context.parentURL?.endsWith('/src/sticky-sketch.ts')
      || ['./table', './mind-map', './connection-line', './sticky-tag-badge', './shape-geometry', './code-block', './board-document-preview', './board-chart-geometry', './board-chart-view', './board-video-tile'].includes(specifier)
      && context.parentURL?.endsWith('/src/board-svg.ts');
    return nextResolve(useSource ? `${specifier}.ts` : specifier, context);
  },
});
const { renderBoardSvg, renderRichBoardSvg } = await import('../../src/board-svg.ts');
hook.deregister();

const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jvyoAAAAASUVORK5CYII=';
const object = (type, id, settings = {}) => ({ type, id, x: 0, y: 0, w: 200, h: 100, ...settings });

test('SVG keeps proportional insets on plain text and the existing insets on shape labels', async () => {
  const paragraph = object('text', 'paragraph', { w: 120, h: 33.5, fontSize: 11.5, text: 'A\nB' });
  const svg = await renderBoardSvg([paragraph]).text();
  assert.match(svg, /<rect x="1" y="1" width="118" height="31.5"/u);
  assert.match(svg, />A<\/tspan>.*>B<\/tspan>/u);
  const shape = object('rect', 'shape', { w: 240, h: 160, fontSize: 11.5, text: 'A' });
  assert.match(await renderBoardSvg([shape]).text(), /<rect x="15" y="15" width="210" height="130"/u);
});

test('SVG preserves two rich heading lines at their original and reduced size', async () => {
  const format = { version: 1, label: { basis: 'A\nB', runs: [{ start: 0, end: 1, underline: true }] } };
  for (const scale of [1, 0.5]) {
    const title = object('text', 'title', { w: 240 * scale, h: 86 * scale, fontWeight: 'bold', fontSize: 30 * scale, text: format.label.basis });
    const blob = await renderRichBoardSvg([title], {}, new Map([[title.id, format]]));
    const svg = await blob.text();
    assert.match(svg, />A<\/text>/u);
    assert.match(svg, />B<\/text>/u);
  }
});

test('SVG rotates only adopted shapes and expands their visual bounds', async () => {
  const legacy = object('rect', 'legacy', { w: 160, h: 40, rotation: 90 });
  const adopted = { ...legacy, id: 'adopted', rotationActive: true, text: 'Libellé', fill: '#abcdef' };
  assert.doesNotMatch(await renderBoardSvg([legacy]).text(), /transform="rotate/);
  const svg = await renderBoardSvg([adopted]).text();
  assert.match(svg, /viewBox="28 -92 104 224"/u);
  assert.match(svg, /<g transform="rotate\(90 80 20\)">.*fill="#abcdef".*Libellé.*<\/g>/u);
  const turned = { ...legacy, shape: 'triangle', turned: true, groupId: 'croquis' };
  assert.match(await renderBoardSvg([turned]).text(), /viewBox="28 -92 104 224".*<g transform="rotate\(90 80 20\)">/su);
});

test('the SVG paints the dashed outline and respects a hidden zone title', async () => {
  const styled = object('frame', 'zone', { text: 'Atelier', stroke: '#8459a2', strokeWidth: 4, linePattern: 'dashed', fill: '#00000000', fontSize: 22 });
  const svg = await renderBoardSvg([styled]).text();
  assert.match(svg, /fill="#000000" fill-opacity="0" stroke="#8459a2" stroke-width="4" stroke-dasharray="12 8"/u);
  assert.match(svg, />Atelier<\/tspan>/u);
  assert.match(svg, /font-size="22"/u);
  assert.doesNotMatch(await renderBoardSvg([{ ...styled, frameTitleHidden: true }]).text(), /Atelier/u);
});

test('a zone title saved on several lines is painted on one, like in its field', async () => {
  for (const [text, shown] of [['\nNouveau', 'Nouveau'], ['Phase 1\n\nDécouvrir\n', 'Phase 1 Découvrir'], ['Nouveau', 'Nouveau']]) {
    const svg = await renderBoardSvg([object('frame', 'zone', { text, w: 600, fontSize: 22 })]).text();
    assert.match(svg, new RegExp(`>${shown}</tspan>`, 'u'), JSON.stringify(text));
  }
  assert.doesNotMatch(await renderBoardSvg([object('frame', 'zone', { text: '\n \n' })]).text(), /<tspan/u);
});

test('SVG bounds include the full scene and preserve an empty viewport', async () => {
  const blank = renderBoardSvg([]);
  assert.equal(blank.type, 'image/svg+xml');
  assert.match(await blank.text(), /width="704" height="424" viewBox="-32 -32 704 424"/);
  const wide = await renderBoardSvg([
    object('rect', 'left', { x: -1e8 }),
    object('rect', 'right', { x: 1e8 }),
  ]).text();
  assert.match(wide, /width="4096" height="1" viewBox="-100000032 -32 200000264 164"/);
  assert.throws(() => renderBoardSvg([object('rect', 'invalid', { x: NaN })]), /coordonnée/);
});

test('SVG draws the frame first, then layers, keeping shape geometry and styles', async () => {
  const svg = await renderBoardSvg([
    object('card', 'front', { text: 'Carte supérieure', layer: 4 }),
    object('frame', 'frame', { text: 'Zone', layer: 100, fontSize: 66 }),
    object('rect', 'star', { x: 80, y: -50, w: 100, h: 200, shape: 'star', strokeWidth: 4, fill: '#abccdd', stroke: '#155756', opacity: 0.5, layer: -2 }),
    object('ellipse', 'circle', { w: 80, h: 40, fill: 'rgb(10, 20, 30)' }),
    object('sticky', 'sticky', { text: 'Note jaune', fill: '#fff1a5', layer: 1 }),
  ]).text();
  assert.match(svg, /viewBox="-32 -125 264 307"/);
  assert.ok(svg.indexOf('Zone</tspan>') < svg.indexOf('<polygon'));
  assert.ok(svg.indexOf('<polygon') < svg.indexOf('<ellipse'));
  assert.ok(svg.indexOf('Note jaune</tspan>') < svg.indexOf('Carte supérieure</tspan>'));
  assert.match(svg, /<g opacity="0\.5"><polygon points="130,-50 142,18 180,26 152,74 162,150 130,108 98,150 108,74 80,26 118,18" fill="#abccdd" stroke="#155756" stroke-width="4"/);
  assert.match(svg, /<ellipse cx="40" cy="20" rx="40" ry="20" fill="rgb\(10, 20, 30\)"/);
  assert.match(svg, /filter="url\(#board-shadow\)"/);
});

test('SVG resolves connectors to current object centers and renders loose lines and pen strokes', async () => {
  const svg = await renderBoardSvg([
    object('connector', 'linked', { fromId: 'one', toId: 'two', points: [{ x: 300, y: 600 }, { x: 600, y: 600 }], stroke: '#007c78' }),
    object('rect', 'one', { x: -100, y: 50, w: 40, h: 20 }),
    object('rect', 'two', { x: 500, y: -150, w: 30, h: 40 }),
    object('line', 'loose', { x: 10, y: 20, points: [{ x: 1, y: 2 }, { x: 10, y: 20 }] }),
    object('arrow', 'arrow', { x: 100, y: 100, w: 30, h: 0 }),
    object('pen', 'dot', { x: 50, y: 70, points: [{ x: 12, y: 16 }] }),
    object('pen', 'path', { x: 15, y: 25, points: [{ x: 0, y: 0 }, { x: 20, y: 30 }, { x: 30, y: 20 }] }),
  ]).text();
  assert.match(svg, /d="M -80 60 L 515 -130 M [^"]+ L 515 -130 L [^"]+" fill="none" stroke="#007c78"/);
  assert.match(svg, /d="M 11 22 L 20 40" fill="none"/);
  assert.match(svg, /d="M 100 100 L 130 100 M [^"]+ L 130 100 L [^"]+"/);
  assert.match(svg, /d="M 62 86 L 62\.1 86"/);
  assert.match(svg, /d="M 15 25 L 35 55 L 45 45"/);
});

test('SVG keeps French text and table cells editable and permits only safe embedded images', async () => {
  const svg = await renderBoardSvg([
    object('text', 'literal', { h: 400, w: 500, text: 'Équipe française 🤝\r\n<script>& "déjà"</script>\u0000\uD800', textAlign: 'right', fontStyle: 'italic', fontWeight: 'bold', textColor: 'url(//exemple.invalid/couleur)' }),
    object('table', 'grid', { w: 300, h: 100, text: 'canevif/table\n[["Équipe","Statut"],["R&D","À lancer"]]' }),
    object('sticky', 'link', { text: 'Guide', linkUrl: 'https://exemple.invalid/lien' }),
    object('image', 'inline', { url: png }),
    object('image', 'remote', { url: 'https://exemple.invalid/image.png' }),
    object('image', 'active', { url: 'data:image/svg+xml;base64,PHN2Zy8+' }),
    object('image', 'pretending', { url: 'data:image/png;base64,PHN2Zy8+' }),
  ]).text();
  assert.match(svg, /font-weight="700" font-style="italic" text-anchor="end"[^>]+fill="#29263d"/);
  assert.match(svg, /Équipe française 🤝<\/tspan><tspan [^>]+>&lt;script&gt;&amp; &quot;déjà&quot;&lt;\/script&gt;��<\/tspan>/);
  assert.match(svg, /<path d="M 150 0 L 150 100 M 0 50 L 300 50"/);
  for (const cell of ['Équipe', 'Statut', 'R&amp;D', 'À lancer']) assert.ok(svg.includes(`${cell}</tspan>`));
  assert.equal([...svg.matchAll(/xlink:href="([^"]+)"/g)][0][1], png);
  assert.equal((svg.match(/<image\b/g) ?? []).length, 1);
  assert.equal((svg.match(/Image non intégrée/g) ?? []).length, 3);
  assert.doesNotMatch(svg, /<script|<foreignObject|exemple\.invalid|data:image\/svg\+xml/);
});

test('automatic sticky SVG preserves word boundaries at comfortable size', async () => {
  const svg = await renderBoardSvg([object('sticky', 'note', { w: 188, h: 160, text: 'Nouvelle idée' })]).text();
  assert.match(svg, /<tspan [^>]+>Nouvelle<\/tspan><tspan [^>]+>idée<\/tspan>/u);
});

test('a sticky pulled in its proportions keeps its lines in SVG, with letters and labels at the same scale', async () => {
  const write = async scale => {
    const svg = await renderBoardSvg([object('sticky', 'note', { w: 160 * scale, h: 160 * scale, text: 'Relire les étapes avec le groupe', tags: ['À revoir'] })]).text();
    return { lines: [...svg.matchAll(/<tspan [^>]+>([^<]+)<\/tspan>/gu)].map(([, line]) => line), sizes: [...svg.matchAll(/font-size="([\d.]+)"/gu)].map(([, size]) => Number(size)) };
  };
  const first = await write(1);
  assert.ok(first.lines.length > 1 && first.sizes.length > 1);
  for (const scale of [0.5, 1.37, 2.2, 6]) {
    const pulled = await write(scale);
    assert.deepEqual(pulled.lines, first.lines);
    for (const [index, size] of pulled.sizes.entries()) assert.ok(Math.abs(size - first.sizes[index] * scale) < 0.02 * Math.max(1, scale), `${size}`);
  }
});

test('a round sticky stays an editable text and ellipse with its explicit border in SVG', async () => {
  const svg = await renderBoardSvg([object('sticky', 'note', { w: 160, h: 160, shape: 'ellipse',
    text: 'Idée', fill: '#fff1a5', strokeWidth: 2 })]).text();
  assert.match(svg, /<ellipse cx="80" cy="80" rx="80" ry="80" fill="#fff1a5" stroke="#534761" stroke-width="2"/u);
  assert.match(svg, />Idée<\/tspan>/u);
});

test('SVG projects a sticky sketch inside the same round silhouette while keeping the literal label', async () => {
  const svg = await renderBoardSvg([object('sticky', 'sketch', { x: 10, y: 30, w: 160, h: 160, shape: 'ellipse',
    text: 'Idée', stickySketch: [[[200, 300], [800, 650]], [[500, 300]]] })]).text();
  const clip = /<clipPath id="(board-clip-\d+)"[^>]*><ellipse cx="90" cy="110" rx="80" ry="80"\/>/u.exec(svg);
  assert.ok(clip);
  assert.ok(svg.includes(`<g clip-path="url(#${clip[1]})"><path d="M 42 78 L 138 134" fill="none" stroke="#23475a" stroke-width="2.88"/>`));
  assert.match(svg, /<circle cx="90" cy="78" r="1.44" fill="#23475a"\/>/u);
  assert.match(svg, />Idée<\/tspan>/u);
});

test('SVG rejects an export above the document budget', () => {
  const nearLimit = png.slice(0, -1).padEnd(749_998, 'A');
  const images = Array.from({ length: 45 }, (_, i) => object('image', `image-${i}`, { url: nearLimit }));
  assert.throws(() => renderBoardSvg(images), /32 Mio/);
});

test('SVG draws a static video tile without embedding the file reference or active markup', async () => {
  const attachmentId = '8fed2481-324a-431f-8b82-2e6af30c329c';
  const svg = await renderBoardSvg([object('video', 'tile', { attachmentId, text: 'Écran & <suite>' })]).text();
  assert.match(svg, /<rect [^>]+fill="#1d2d4b"/u);
  assert.match(svg, /<circle [^>]+fill="#dfebfd"/u);
  assert.match(svg, />Écran &amp; &lt;suite&gt;<\/text>/u);
  assert.ok(!svg.includes(attachmentId));
  assert.doesNotMatch(svg, /<(video|script|foreignObject)\b/u);
});

test('SVG code retains whitespace, blank lines and literal markup inside its clip', async () => {
  const svg = await renderBoardSvg([
    object('code', 'snippet', { w: 410, h: 122, text: '  let café = 1\n\n\t<élément>&\n    fin' }),
  ]).text();
  assert.match(svg, /font-family="ui-monospace, /);
  assert.match(svg, /xml:space="preserve" fill="#[\da-f]{6}" clip-path="url\(#[^\)]+\)">/u);
  assert.match(svg, />  let café = 1<\/tspan><tspan[^>]*><\/tspan><tspan[^>]*>    &lt;élément&gt;&amp;<\/tspan><tspan[^>]*>    fin<\/tspan>/u);
  assert.doesNotMatch(svg, /<élément>/u);
});

test('SVG chart uses vector marks, numeric axes and literal data labels', async () => {
  const settings = { w: 490, h: 300 };
  const title = 'Recettes & charges';
  const columnChart = encodeBoardChart({ kind: 'bar', title, series: 'Atelier', unit: '€',
    rows: [{ label: '<Coûts>', value: -3.5 }, { label: 'Ventes', value: 4 }] });
  const pieChart = encodeBoardChart({ kind: 'pie', title: 'Part unique', series: '', unit: '', rows: [{ label: 'Tout', value: 1 }] });
  const svg = await renderBoardSvg([object('chart', 'bar', { ...settings, text: columnChart }),
    object('chart', 'pie', { ...settings, x: 520, text: pieChart })]).text();
  assert.match(svg, />Recettes &amp; charges<\/text>/u);
  assert.match(svg, />&lt;Coûts&gt;<\/text>/u);
  assert.match(svg, />-4<\/text>/u);
  assert.match(svg, /<rect [^>]+ fill="#0e7770"\/>/u);
  assert.match(svg, /<path d="M [^"]+ A [^"]+ A [^"]+ Z" fill="#0e7770"/u);
  assert.doesNotMatch(svg, /<Coûts>|canevif-chart\/|<foreignObject/u);
});

test('SVG document preview preserves structured line order and escapes the editable content inside its clip', async () => {
  const text = encodeBoardDocument({ title: 'Réunion & <suite>', blocks: [
    { id: 'internal-heading', kind: 'heading', text: 'Ordre du jour' },
    { id: 'internal-body', kind: 'paragraph', text: 'Relire "notes" et <repère>' },
    { id: 'internal-bullet', kind: 'bullet', text: 'Premier point' },
    { id: 'internal-done', kind: 'checklist', text: 'Validé', checked: true },
    { id: 'internal-open', kind: 'checklist', text: 'À vérifier', checked: false },
  ] });
  const document = object('document', 'internal-object', { x: 24, y: 36, w: 380, h: 230, text });
  const svg = await renderBoardSvg([document]).text();

  const clip = svg.match(/<clipPath id="([^"]+)" clipPathUnits="userSpaceOnUse"><rect x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"\/><\/clipPath>/u);
  assert.ok(clip, 'The document preview has its own clip rectangle');
  const [, clipId, ...geometry] = clip;
  const [x, y, width, height] = geometry.map(Number);
  assert.ok(x > document.x && y > document.y && width > 0 && height > 0);
  assert.ok(x + width < document.x + document.w && y + height < document.y + document.h);
  const group = svg.split(`<g clip-path="url(#${clipId})"`)[1]?.split('</g>')[0];
  assert.ok(group, 'The document text uses its preview clip');
  assert.deepEqual([...group.matchAll(/<text\b[^>]*>([^<]*)<\/text>/gu)].map(([, line]) => line), [
    'Document', 'Réunion &amp; &lt;suite&gt;', 'Ordre du jour', 'Relire &quot;notes&quot; et &lt;repère&gt;',
    '•  Premier point', '✓  Validé', '□  À vérifier',
  ]);
  assert.doesNotMatch(svg, /canevif\/document|internal-|<suite>|<repère>|&quot;checked&quot;/u);

  const compact = await renderBoardSvg([{ ...document, w: 110, h: 68 }]).text();
  assert.match(compact, /clip-path="url\(#[^")]+\)"/u);
  // Sur une carte étroite, le titre continue à la ligne.
  assert.match(compact, /Réunion/u);
  assert.doesNotMatch(compact, /Ordre du jour|Relire|Premier point|Validé|À vérifier/u);
});

test('an SVG subset retains the lanes of its reference scene without rendering excluded siblings', async () => {
  const first = object('rect', 'from', { x: 0 });
  const last = object('rect', 'to', { x: 480 });
  const line = label => object('connector', label, { fromId: first.id, toId: last.id, lineAnchors: 'outline', lineRoute: 'curve', text: label });
  const left = line('Trajet-un'), right = line('Trajet-deux');
  const referenceScene = [first, last, left, right];
  const full = await renderBoardSvg(referenceScene).text();
  const crop = await renderBoardSvg([left], { referenceScene }).text();
  const route = Array.from(full.matchAll(/<path d="([^"]* C [^"]+)"/gu), match => match[1]);
  assert.equal(new Set(route).size, 2);
  assert.equal(route.filter(item => crop.includes(item)).length, 1);
  assert.match(crop, /Trajet-un<\/text>/u);
  assert.doesNotMatch(crop, /Trajet-deux/u);
  const independent = await renderBoardSvg([left], { referenceScene: [first, last, left] }).text();
  assert.doesNotMatch(independent, /<path d="[^"]* C /u);
});

test('SVG draws a placed icon as a vector path and keeps any other image', async () => {
  const icon = object('image', 'icon', { x: 10, y: 20, w: 240, h: 240, url: libraryIcon('tractor', '#243e52'), imageAlt: 'Un "tracteur"', fill: '#00000000', strokeWidth: 0, opacity: .5 });
  const { fetch } = globalThis;
  globalThis.fetch = async () => Response.json({ paths: { tractor: iconPaths.get('tractor') } });
  try {
    const svg = await (await renderRichBoardSvg([icon, object('image', 'other', { url: png })])).text();
    assert.match(svg, /<g opacity="0\.5">/u);
    assert.ok(svg.includes(`<g transform="translate(10 20) scale(10)" role="img" aria-label="Un &quot;tracteur&quot;"><path d="${iconPaths.get('tractor')}" fill="none" stroke="#243e52" stroke-width="2"`));
    assert.equal((svg.match(/<image\b/gu) ?? []).length, 1);
  } finally { globalThis.fetch = fetch; }
});

test('SVG: a passage in a shape keeps its style, and every text keeps its spaces', async () => {
  const format = { version: 1, label: { basis: 'Un mot gras puis', runs: [{ start: 7, end: 11, bold: true, color: '#ff0000' }] } };
  const shape = object('rect', 'shape', { w: 300, text: format.label.basis });
  const svg = await (await renderRichBoardSvg([shape], {}, new Map([[shape.id, format]]))).text();
  assert.match(svg, /fill="#ff0000"[^>]*>gras</u);
  const texts = svg.match(/<text [^>]*>/gu);
  assert.ok(texts.length && texts.every(tag => tag.includes('xml:space="preserve"')));
});

test('SVG: a transparent color is written in two attributes, and a web address in a cell looks like a link', async () => {
  const svg = await renderBoardSvg([object('frame', 'area', { text: 'Zone "fill="#11223344""' })]).text();
  assert.doesNotMatch(svg, /(?:fill|stroke)="#[\da-f]{8}"/iu);
  assert.match(svg, /fill="#ffffff" fill-opacity="0\.79"/u);
  assert.match(svg, /#11223344/u, 'le texte de la zone n’est pas touché');
  const grid = await renderBoardSvg([object('table', 'grid', { w: 500, text: 'canevif/table\n' + JSON.stringify([['Voir https://example.test/a ici']]) })]).text();
  assert.match(grid, /text-decoration="underline">https:\/\/example\.test\/a<\/tspan>/u);
});

test('a transparent object leaves nothing to read in the SVG', async () => {
  const svg = await renderBoardSvg([object('sticky', 'seen', { x: 0, y: 0, w: 100, h: 80, text: 'Visible' }),
    object('sticky', 'unseen', { x: 0, y: 100, w: 100, h: 80, text: 'Invisible', opacity: 0 }),
    object('table', 'grid', { x: 200, y: 0, w: 200, h: 100, text: 'Case\tcachée', opacity: 0 })]).text();
  assert.match(svg, /Visible/u);
  assert.doesNotMatch(svg, /Invisible|Case|cachée/u);
});

test('une étiquette en hébreu garde sa place, et sa ponctuation suit ses mots', async () => {
  const chip = async tag => (await renderBoardSvg([object('sticky', 'note', { w: 160, h: 160, text: '', tags: [tag] })]).text()).match(new RegExp(`<text ([^>]*)>${tag.replace(/[()]/gu, '\\$&')}</text>`, 'u'))[1];
  const [latin, hebrew] = [await chip('Fait (1)!'), await chip('שלום (1)!')];
  assert.doesNotMatch(latin, /direction|text-anchor/u);
  assert.match(hebrew, /direction="rtl" text-anchor="end"/u);
  const x = attributes => attributes.match(/ x="([\d.]+)"/u)[1];
  assert.equal(x(hebrew), x(latin));
});
