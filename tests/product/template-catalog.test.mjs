import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { readTemplateCatalog, readTemplateFile, templateFolder, translateTemplate } from '../../server/template-catalog.mjs';
import { frameContentTop, frameTitleInside } from '../../server/frame-appearance.mjs';
import { textWidth } from './letter-widths.mjs';
import { templateCategories, templateLimits } from '../../server/template-categories.mjs';

test('chaque modèle livré se lit, reste léger et ne désigne personne', () => {
  const files = readdirSync(templateFolder).filter(file => file.endsWith('.json'));
  const catalog = readTemplateCatalog();
  assert.deepEqual(catalog.map(({ id }) => id), files.sort().map(file => `canevif.${file.slice(0, -5)}`));
  assert.ok(catalog.length >= 100);
  assert.equal(new Set(catalog.map(({ name }) => name)).size, catalog.length);
  // Une catégorie proposée a de quoi montrer, sauf celles que chacun remplit.
  const filled = new Set(catalog.flatMap(({ category, also = [] }) => [category, ...also]));
  assert.deepEqual(templateCategories.filter(({ id }) => !filled.has(id)).map(({ id }) => id), ['other']);
  for (const { id, name, description, guide, category, objects, payload } of catalog) {
    // Durée et nombre de personnes : dans la fenêtre et sur le tableau.
    assert.match(guide, /^(?:Au fil de l’eau|\d.*(?:h|min|\d)) · \d+(?: à \d+)? personnes?$/u, id);
    assert.ok(JSON.parse(payload).objects.some(({ text }) => text?.replaceAll('\u00a0', ' ') === guide), id);
    assert.ok(name.length <= templateLimits.name && description.length <= templateLimits.description, id);
    assert.ok(templateCategories.some(entry => entry.id === category), id);
    const scene = JSON.parse(payload);
    assert.ok(objects > 0 && scene.objects.length === objects, id);
    assert.doesNotMatch(payload, /cardAssigneeId|"locked"|https?:|data:image|@/u, id);
    // Les zones d’un modèle ont le même titre que les zones neuves : à l’intérieur, lisible, au-dessus du contenu.
    // Une zone en grille compte sa place sous le titre ; les colonnes d’un planificateur ont le titre plus petit de l’application.
    const grids = new Set(scene.gridAreas?.map(({ objectId }) => objectId));
    for (const zone of scene.objects.filter(({ type }) => type === 'frame')) {
      assert.ok(frameTitleInside(zone) && zone.fontSize >= (grids.has(zone.id) && zone.points ? 20 : 28), `${id} : ${zone.text}`);
      for (const child of scene.objects.filter(({ frameParentId }) => frameParentId === zone.id)) {
        // Une pastille ou une durée peut se tenir à droite du titre, dans sa bande.
        const beside = child.x >= zone.x + 16 + textWidth(zone.text, zone.fontSize) && child.x + child.w <= zone.x + zone.w && child.y >= zone.y;
        assert.ok((child.y >= (grids.has(zone.id) ? zone.y : frameContentTop(zone)) || beside) && child.y + child.h <= zone.y + zone.h, `${id} : ${child.text}`);
      }
    }
    // Les textes de départ guident sans rien reprendre d’un autre produit.
    assert.doesNotMatch(payload + name + description, /mural|miro|figma/iu, id);
  }
});

test('chaque modèle livré existe dans chaque langue, avec le même dessin et tous ses textes traduits', () => {
  const languages = readdirSync(templateFolder, { withFileTypes: true }).filter(entry => entry.isDirectory()).map(({ name }) => name);
  assert.ok(languages.includes('en'));
  for (const { id, payload, translations } of readTemplateCatalog()) {
    assert.deepEqual(Object.keys(translations), languages, id);
    for (const language of languages) {
      const other = translations[language];
      assert.equal(other.id, id);
      if (language === 'en') assert.match(other.guide, /^(?:Ongoing|\d.*(?:h|min)) · \d+(?:–\d+)? (?:people|person)$/u, id);
      const drawing = text => JSON.parse(text).objects.map(({ text: _text, tags, ...rest }) => ({ ...rest, tags: tags?.length }));
      assert.deepEqual(drawing(other.payload), drawing(payload), id);
      if (language === 'en') assert.doesNotMatch(other.payload + other.name + other.description, /[À-ÖØ-öø-ÿ«»]/u, id);
      // Un texte retiré du modèle ne garde pas sa traduction.
      const file = `${id.slice('canevif.'.length)}.json`;
      const { texts } = JSON.parse(readFileSync(new URL(`${language}/${file}`, templateFolder), 'utf8'));
      for (const french of Object.keys(texts)) assert.ok(payload.includes(JSON.stringify(JSON.stringify(french)).slice(3, -3)) || payload.includes(JSON.stringify(french)), `${id} : ${french}`);
    }
  }
  // Une étiquette suit la langue sur chaque post-it et dans la liste du tableau.
  const plan = readTemplateFile('essai', translateTemplate(JSON.stringify({ name: 'Plan', description: 'Essai', category: 'planning', scene: {
    objects: [{ id: randomUUID(), type: 'sticky', x: 0, y: 0, w: 160, h: 160, text: 'Idée', fill: '#fff2a8', tags: ['À faire'] }], stickyTags: [{ label: 'À faire', color: '#dbeafe' }] } }),
  { name: 'Plan', description: 'Try', texts: { Idée: 'Idea', 'À faire': 'To do' } }));
  assert.deepEqual([JSON.parse(plan.payload).objects[0].tags, JSON.parse(plan.payload).stickyTags.map(({ label }) => label)], [['To do'], ['To do']]);
  const [file] = readdirSync(templateFolder).filter(name => name.endsWith('.json'));
  const raw = readFileSync(new URL(file, templateFolder), 'utf8');
  assert.throws(() => translateTemplate(raw, { name: 'A', description: 'B', guide: 'C', texts: {} }), /n’est pas traduit/u);
  assert.throws(() => translateTemplate(raw, { name: 'A', description: 'B', texts: {} }), /durée et le nombre de personnes ne sont pas traduits/u);
});

test('un fichier invalide est refusé avec son nom', async t => {
  const folder = await mkdtemp(join(tmpdir(), 'canevif-templates-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const [file] = readdirSync(templateFolder).filter(name => name.endsWith('.json'));
  const valid = JSON.parse(readFileSync(new URL(file, templateFolder), 'utf8'));
  const read = change => readTemplateFile('essai', JSON.stringify({ ...valid, ...change }));
  assert.equal(read({}).id, 'canevif.essai');
  assert.throws(() => read({ category: 'inconnue' }), /catégorie/u);
  for (const also of [['inconnue'], [valid.category], ['agile', 'agile'], 'agile']) assert.throws(() => read({ also }), /autre catégorie/u);
  assert.throws(() => read({ keywords: 'x'.repeat(201) }), /mots voisins/u);
  assert.throws(() => read({ description: '' }), /description/u);
  assert.throws(() => read({ name: 'x'.repeat(templateLimits.name + 1) }));
  assert.throws(() => read({ scene: { ...valid.scene, objects: [{ id: 'a', type: 'inconnu' }] } }));
  assert.throws(() => readTemplateFile('Essai 1', JSON.stringify(valid)), /minuscules/u);
  await writeFile(join(folder, 'casse.json'), '{');
  assert.throws(() => readTemplateCatalog(pathToFileURL(`${folder}/`)), /casse\.json/u);
});
