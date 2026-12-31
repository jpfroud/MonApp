import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { templateFolder, readTemplateCatalog } from '../../server/template-catalog.mjs';
import { portableSceneLimits } from '../../server/portable-scene.mjs';
import { layoutGridArea } from '../../server/grid-area-layout.mjs';
import { parseTableText, serializeTableText } from '../../server/table-text.mjs';
import { builtTemplates } from '../../scripts/templates/build.mjs';
import { widthMargin } from '../../scripts/templates/kit.mjs';
import { overlaps } from '../../scripts/templates/overlaps.mjs';
import { decodeBoardChart } from '../../server/board-chart.mjs';
import { installTextMeasure, textWidth } from './letter-widths.mjs';

installTextMeasure();
const { fittedTextHeight, stickyLabelFontSize, stickyLabelOverflows } = await import('../../src/board-rich-text-canvas.ts');
const { colorContrast, frameTitleColor, objectBodyFill, textStyle } = await import('../../src/canvas-object-style.ts');
const { shapeLabelArea } = await import('../../src/shape-geometry.ts');
const { readTableStyle } = await import('../../src/table-style.ts');

const paper = '#ffffff';
/** Chaque modèle livré, dans chaque langue. */
const pages = readTemplateCatalog().flatMap(template => Object.entries({ fr: template, ...template.translations })
  .map(([language, { payload }]) => ({ name: `${template.id} (${language})`, scene: JSON.parse(payload) })));

/** Lignes que prend un texte ; un mot trop long pour la largeur n’y tient pas. */
function lines(text, room, size) {
  const width = room * widthMargin;
  return text.split('\n').reduce((total, paragraph) => {
    let used = 0, count = 1;
    for (const word of paragraph.split(' ')) {
      const length = textWidth(word, size), space = used ? textWidth(' ', size) : 0;
      if (length > width) return Infinity;
      if (used + space + length > width) { count += 1; used = length; } else used += space + length;
    }
    return total + count;
  }, 0);
}

/** Un texte de forme garde sa taille et tient dans la place que laisse son contour : la moitié d’un losange, presque tout un rectangle. */
function shapeFits(object) {
  const { box } = shapeLabelArea(object), { fontSize, padding } = textStyle(object);
  return fontSize === object.fontSize && lines(object.text, box.w - Math.min(2 * padding, box.w * .2), fontSize) * fontSize * 1.2 <= box.h;
}

test('aucun texte d’un modèle livré ne déborde, dans aucune langue', () => {
  const long = [];
  for (const { name, scene } of pages) for (const object of scene.objects) {
    const { type, text, w, h, fontSize } = object;
    if (!text || type === 'connector') continue;
    const fits = type === 'text' ? fittedTextHeight({ ...object, w: w * widthMargin }) <= h
      : type === 'sticky' ? !stickyLabelOverflows(object) && stickyLabelFontSize(object) >= 15
        : type === 'chart' ? decodeBoardChart(text).rows.every(({ label }) => label.length <= 16)
        : type === 'frame' ? textWidth(text, fontSize) <= (w - 32) * widthMargin
          : type === 'table' ? parseTableText(text).every((row, r) => row.every((cell, c) => {
            const { sizes } = readTableStyle(object.points);
            const size = fontSize ?? 18, width = sizes?.columns?.[c] ?? w / row.length, height = sizes?.rows?.[r] ?? h / parseTableText(text).length;
            return !cell || lines(cell, width - 16, size) * size * 1.35 <= height - 12;
          }))
            : shapeFits(object);
    if (!fits) long.push(`${name} : ${text.slice(0, 80)}`);
  }
  assert.deepEqual(long, []);
});

test('rien ne se recouvre dans un modèle livré : ni texte caché, ni post-it à cheval sur une zone, ni trait sur des mots', () => {
  const hidden = pages.flatMap(({ name, scene }) => overlaps(scene.objects, new Set(scene.gridAreas?.map(({ objectId }) => objectId))).map(problem => `${name} : ${problem}`));
  assert.deepEqual(hidden, []);
  // Le contrôle voit bien ce qu’il annonce.
  const note = (id, x) => ({ id, type: 'sticky', x, y: 0, w: 100, h: 100, text: id });
  const zone = { id: 'zone', type: 'frame', x: 0, y: -80, w: 150, h: 200, text: 'Zone', fontSize: 28, fill: '#f5f7f9', shape: 'rectangle' };
  assert.deepEqual(overlaps([note('a', 0), note('b', 100)]), []);
  assert.match(overlaps([note('a', 0), note('b', 60)]).join(), /« b » couvre sticky « a »/u);
  assert.match(overlaps([zone, { ...note('a', 100), frameParentId: 'zone' }]).join(), /dépasse/u);
  assert.match(overlaps([zone, note('a', 20)]).join(), /ne suit pas/u);
  assert.match(overlaps([note('a', 0), { id: 'trait', type: 'line', x: -50, y: 50, w: 300, h: 0, points: [{ x: 0, y: 0 }, { x: 300, y: 0 }] }]).join(), /Un trait barre/u);
  const trait = (y, more) => ({ id: 'trait', type: 'line', x: -50, y, w: 300, h: 0, points: [{ x: 0, y: 0 }, { x: 300, y: 0 }], ...more });
  assert.match(overlaps([zone, trait(-60)]).join(), /Un trait barre le titre/u);
  assert.match(overlaps([zone, { ...note('a', 20), y: -70, h: 60, frameParentId: 'zone' }]).join(), /couvre le titre/u);
  const table = { id: 'table', type: 'table', x: 0, y: 0, w: 200, h: 100, text: serializeTableText([['Un', ''], ['', '']]), points: [] };
  assert.match(overlaps([table, trait(25)]).join(), /Un trait barre le titre ou une case/u);
  assert.deepEqual(overlaps([table, trait(75)]), []);
  assert.match(overlaps([trait(50), { id: 'fond', type: 'rect', x: -100, y: 0, w: 400, h: 100, fill: '#ffffff' }]).join(), /se cache derrière/u);
  const link = (width, text) => [note('a', 0), note('b', 100 + width), { id: 'lien', type: 'connector', fromId: 'a', toId: 'b', lineAnchors: 'outline', lineRoute: 'straight', x: 50, y: 50, w: 100 + width, h: 0, points: [{ x: 0, y: 0 }, { x: 100 + width, y: 0 }], text }];
  assert.deepEqual(overlaps(link(200, 'Oui')), []);
  assert.match(overlaps(link(40, 'Un mot beaucoup trop long')).join(), /Le mot « Un mot beaucoup trop long »/u);
  const node = (id, x, parent) => ({ ...note(id, x), type: 'rect', shape: 'rounded-rectangle', mindMapParentId: parent });
  assert.match(overlaps([node('racine', 0, null), node('milieu', 200, 'racine'), node('bout', 400, 'racine')]).join(), /Une branche passe sous rect « milieu »/u);
});

test('chaque texte se lit sur son fond : contraste de 4,5 au moins', () => {
  const pale = [];
  for (const { name, scene } of pages) {
    const known = new Map(scene.objects.map(object => [object.id, object]));
    for (const object of scene.objects) {
      if (!object.text || ['connector', 'chart'].includes(object.type)) continue;
      if (object.type === 'table') {
        const { fills, formats } = readTableStyle(object.points);
        parseTableText(object.text).forEach((row, r) => row.forEach((cell, c) => {
          const [under, ink] = [fills.get(`${r}:${c}`) ?? object.fill ?? paper, formats?.get(`${r}:${c}`)?.color ?? object.textColor ?? '#1f3547'];
          if (cell && !((colorContrast(ink, under) ?? 0) >= 4.5)) pale.push(`${name} : ${cell} (${ink} sur ${under})`);
        }));
        continue;
      }
      const under = object.type === 'text' ? object.frameParentId ? objectBodyFill(known.get(object.frameParentId)) : paper : objectBodyFill(object);
      const ink = object.type === 'frame' ? frameTitleColor(object) : textStyle(object).textColor;
      if (!((colorContrast(ink, under) ?? 0) >= 4.5)) pale.push(`${name} : ${object.text} (${ink} sur ${under})`);
    }
  }
  assert.deepEqual(pale, []);
});

test('un modèle livré reste léger, et ses grilles sont déjà rangées comme l’application les range', () => {
  for (const { name, scene } of pages) {
    assert.ok(scene.objects.length <= portableSceneLimits.objects, name);
    const known = new Map(scene.objects.map(object => [object.id, object]));
    for (const { objectId, noteIds } of scene.gridAreas ?? []) {
      const area = known.get(objectId);
      const { h, placements } = layoutGridArea(area, noteIds.map(id => known.get(id)));
      assert.equal(area.h, h, `${name} : ${area.text}`);
      placements.forEach(({ x, y }, index) => assert.deepEqual([known.get(noteIds[index]).x, known.get(noteIds[index]).y], [x, y], `${name} : ${area.text}`));
    }
  }
});

test('les fichiers livrés sont bien ceux que dessine scripts/templates', async () => {
  for (const { slug, french, english } of await builtTemplates()) {
    const retouched = `${slug} : lancer node scripts/templates/build.mjs`;
    assert.ok(readFileSync(new URL(`${slug}.json`, templateFolder), 'utf8') === french, retouched);
    assert.ok(readFileSync(new URL(`en/${slug}.json`, templateFolder), 'utf8') === english, retouched);
  }
});
