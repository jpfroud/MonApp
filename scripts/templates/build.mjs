#!/usr/bin/env node
// Écrit dans server/templates les modèles dessinés dans scripts/templates/drawings : le fichier français, puis sa traduction anglaise.
// node scripts/templates/build.mjs [nom…]
import { readdirSync, writeFileSync } from 'node:fs';
import { readTemplateFile, templateFolder, translateTemplate } from '../../server/template-catalog.mjs';
import { Drawing, guidance, pair } from './kit.mjs';
import { overlaps } from './overlaps.mjs';

const folder = new URL('./drawings/', import.meta.url);
const wanted = new Set(process.argv.slice(2));

export async function builtTemplates() {
  const files = readdirSync(folder).sort();
  const lists = await Promise.all(files.map(file => import(new URL(file, folder).href)));
  const problems = [];
  const built = lists.flatMap(({ default: templates }) => Object.entries(templates)).map(([slug, { category, also = [], time, people, draw, ...words }]) => {
    const [name, description, keywords] = [words.name, words.description, words.keywords].map(pair);
    const guide = guidance(time, people);
    const drawing = new Drawing(slug, guide);
    try { draw(drawing); }
    catch (error) { throw new Error(`${slug} : ${error.message}`, { cause: error }); }
    drawing.problems.push(...overlaps(drawing.painted(), new Set(drawing.gridAreas.map(({ objectId }) => objectId))));
    if (drawing.problems.length) { problems.push(slug, ...drawing.problems); return []; }
    const french = JSON.stringify({ format: 'canevif-board', version: 3, name: name[0], description: description[0], category, ...(also.length && { also }), guide: guide[0], keywords: keywords[0],
      scene: { objects: drawing.painted(), ...(drawing.gridAreas.length && { gridAreas: drawing.gridAreas }) } }, null, 1);
    const english = { name: name[1], description: description[1], guide: guide[1], keywords: keywords[1], texts: drawing.texts };
    readTemplateFile(slug, french);
    readTemplateFile(slug, translateTemplate(french, english));
    return { slug, french: `${french}\n`, english: `${JSON.stringify(english, null, 1)}\n` };
  });
  if (problems.length) throw new Error(problems.join('\n'));
  return built;
}

if (import.meta.main) {
  for (const { slug, french, english } of await builtTemplates()) {
    if (wanted.size && !wanted.has(slug)) continue;
    writeFileSync(new URL(`${slug}.json`, templateFolder), french);
    writeFileSync(new URL(`en/${slug}.json`, templateFolder), english);
  }
}
