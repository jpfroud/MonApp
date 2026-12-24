import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { after, test } from 'node:test';
import { installTexts } from '../../src/i18n/text.ts';

const folder = new URL('../../src/i18n/en/', import.meta.url);
const catalogues = readdirSync(folder).filter(name => name.endsWith('.json') && name !== 'language.json').map(name => JSON.parse(readFileSync(new URL(name, folder), 'utf8')));
// Les libellés se lisent au chargement des modules, comme dans la page.
installTexts({ language: 'en', locale: 'en-US', catalogues });
const sources = new URL('../../src/', import.meta.url).href;
const hook = registerHooks({
  resolve(specifier, context, nextResolve) {
    const typescript = specifier.startsWith('.') && context.parentURL?.startsWith(sources) && new URL(`${specifier}.ts`, context.parentURL);
    return nextResolve(typescript && existsSync(typescript) ? typescript.href : specifier, context);
  },
});
const { reactionNameParts } = await import('../../src/sticky-reaction-names.ts?en');
const { colorName } = await import('../../src/board-panels/search-filters.ts?en');
hook.deregister();
after(() => installTexts({ language: 'fr', locale: 'fr-FR', catalogues: [] }));

const people = reaction => reactionNameParts(reaction).map(({ text }) => text).join('');

test('the people behind a reaction are listed as an English sentence', () => {
  assert.equal(people({ count: 5, mine: true, names: ['Ana'] }), 'You, Ana, and 3 other people');
  assert.equal(people({ count: 2, mine: true }), 'You and 1 other person');
  assert.equal(people({ count: 1 }), '1 person');
  assert.equal(people({ count: 4 }), '4 people');
});

test('a translucent color reads in English', () => {
  assert.equal(colorName('#12345680'), '#123456 at 50%');
});
