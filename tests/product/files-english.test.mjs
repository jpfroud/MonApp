import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { after, test } from 'node:test';
import { installTexts } from '../../src/i18n/text.ts';

const folder = new URL('../../src/i18n/en/', import.meta.url);
const catalogues = readdirSync(folder).filter(name => name.endsWith('.json') && name !== 'language.json').map(name => JSON.parse(readFileSync(new URL(name, folder), 'utf8')));
const speak = language => installTexts(language === 'en' ? { language, locale: 'en-US', catalogues } : { language: 'fr', locale: 'fr-FR', catalogues: [] });
const sources = new URL('../../src/', import.meta.url).href;
const hook = registerHooks({
  resolve(specifier, context, nextResolve) {
    const typescript = specifier.startsWith('.') && context.parentURL?.startsWith(sources) && new URL(`${specifier}.ts`, context.parentURL);
    return nextResolve(typescript && existsSync(typescript) ? typescript.href : specifier, context);
  },
});
const { boardSelectionOrgChartCsv, orgChartFromCsv } = await import('../../src/org-chart-csv.ts');
const { boardSelectionMermaid } = await import('../../src/board-mermaid-export.ts');
const { boardMindmapSelectionMermaid } = await import('../../src/board-mindmap-mermaid-export.ts');
const { prepareMermaidScene } = await import('../../src/mermaid-scene.ts');
const { stickyNotesCsv } = await import('../../src/board-text-csv.ts');
hook.deregister();
after(() => speak('fr'));

const texts = objects => objects.map(({ text }) => text ?? '');
const languages = ['fr', 'en'];

test('un organigramme exporté dans une langue se relit dans l’autre, en-têtes français compris', () => {
  const source = 'Identifiant;Responsable;Nom;Fonction\r\na;;Ana Stone;Lead\r\nb;a;Max Reed;Designer\r\n';
  const files = languages.map(language => { speak(language); return boardSelectionOrgChartCsv(orgChartFromCsv(source).objects); });
  assert.match(files[0], /^\uFEFF?"?PersonID/u);
  for (const [index, file] of files.entries()) {
    speak(languages[1 - index]);
    assert.deepEqual(orgChartFromCsv(file).people.map(({ name, title }) => [name, title]), [['Ana Stone', 'Lead'], ['Max Reed', 'Designer']]);
  }
});

test('un schéma et une carte mentale Mermaid sont les mêmes dans les deux langues et se relisent', () => {
  for (const [source, write] of [['flowchart LR\n  A[Ask] --> B{Fine?}', boardSelectionMermaid], ['mindmap\n  Root\n    One\n    Two', boardMindmapSelectionMermaid]]) {
    speak('fr');
    const { objects } = prepareMermaidScene(source);
    const written = languages.map(language => { speak(language); return write(objects, objects); });
    assert.equal(written[0], written[1]);
    assert.deepEqual(texts(prepareMermaidScene(written[1]).objects).sort(), texts(objects).sort());
  }
});

test('un fichier et un refus suivent la langue de la personne', () => {
  const note = { id: 'n', type: 'sticky', x: 0, y: 0, w: 160, h: 160, text: 'Hello' };
  const header = language => { speak(language); return stickyNotesCsv([note]).split(/\r?\n/u)[0].replace(/["\uFEFF]/gu, '').split(/[;,]/u); };
  assert.deepEqual(header('fr').slice(0, 5), ['Identifiant', 'Texte', 'Couleur', 'Largeur', 'Hauteur']);
  assert.deepEqual(header('en').slice(0, 5), ['ID', 'Text', 'Color', 'Width', 'Height']);
  assert.throws(() => prepareMermaidScene('classDiagram\nclass'), /^Error: Line 2 — /u);
  assert.equal(prepareMermaidScene('mindmap\n  Root\n    One').summary, '2 nodes, 1 branch');
});
