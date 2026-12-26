// Icônes et émojis cherchés en anglais. Le catalogue s’installe avant les modules, comme dans la page.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { installTexts } from '../../src/i18n/text.ts';
import { installWords } from '../../src/i18n/words.ts';

registerHooks({ resolve: (specifier, context, next) => next(specifier.startsWith('.') && !/\.\w+$/u.test(specifier) ? specifier + '.ts' : specifier, context) });

const french = await import('../../src/icon-library/catalog.ts');
const { searchIcons: searchInFrench } = await import('../../src/icon-library/search.ts');

const folder = new URL('../../src/i18n/en/', import.meta.url);
const read = path => JSON.parse(readFileSync(new URL(path, folder), 'utf8'));
installTexts({ language: 'en', locale: 'en-US', catalogues: readdirSync(folder).filter(name => name.endsWith('.json') && name !== 'language.json').map(read) });
for (const list of ['icons', 'emojis']) installWords(list, read(`words/${list}.json`));

// Une adresse différente donne une seconde copie du module : la recherche française garde son propre catalogue.
registerHooks({ resolve(specifier, context, next) {
  const found = next(specifier, context);
  const mine = context.parentURL?.endsWith('?en') || specifier.endsWith('?en');
  return mine && found.url.includes('/src/icon-library/') && !found.url.endsWith('?en') ? { ...found, url: found.url + '?en' } : found;
} });
const { iconCategories } = await import('../../src/icon-library/catalog.ts?en');
const { searchIcons } = await import('../../src/icon-library/search.ts?en');
const { findEmojis, readEmojiFamilies } = await import('../../src/emoji/emojis.ts');

const icons = iconCategories.flatMap(category => category.icons);
const labels = query => searchIcons(query).icons.map(icon => icon.label);

test('chaque icône a un nom anglais unique, court et bien écrit', () => {
  const known = french.iconCategories.flatMap(category => category.icons);
  assert.deepEqual(Object.keys(read('words/icons.json')).sort(), known.map(icon => icon.id).sort());
  assert.deepEqual(icons.map(icon => icon.id), known.map(icon => icon.id));
  assert.equal(new Set(icons.map(icon => icon.label.toLowerCase())).size, icons.length);
  for (const { id, label, synonyms } of icons) {
    assert.ok(label.length <= 40 && /^[A-Z\d]/u.test(label) && !/[.'"]|\s$|[À-ÿ]/u.test(label), `${id} : ${label}`);
    assert.ok(synonyms.length > 2, id);
  }
  assert.ok(iconCategories.every(({ label }) => !/[À-ÿ]|\bet\b/u.test(label)));
});

test('la recherche d’icônes comprend l’anglais, singulier et pluriel, et les mots français trouvent encore', () => {
  for (const [queries, label] of [
    [['light bulb', 'lightbulb', 'idea', 'ampoule', 'idée'], 'Lightbulb'],
    [['house', 'houses', 'home', 'maison'], 'House'],
    [['rocket', 'rockets', 'launch', 'fusée'], 'Rocket'],
    [['team', 'équipe'], 'People'],
    [['calendar', 'calendars', 'calendrier'], 'Calendar'],
    [['battery', 'batteries'], 'Battery'],
    [['left arrow', 'arrow to the left', 'flèche vers la gauche'], 'Left arrow'],
    [['bicycle', 'bike', 'vélo'], 'Bicycle'],
    [['traffic lights', 'feu tricolore'], 'Traffic lights'],
    [['horse', 'horses', 'cheval', 'chevaux'], 'Horse'],
  ]) for (const query of queries) assert.ok(labels(query).slice(0, 3).includes(label), `${query} : ${labels(query).slice(0, 5).join(', ')}`);
  // Tout nom français mène encore à son icône.
  const lost = french.iconCategories.flatMap(category => category.icons).filter(({ id, label }) => !searchIcons(label).icons.some(icon => icon.id === id));
  // Les autres mots français aussi : « or » est un métal avant d’être une liaison.
  assert.ok(searchIcons('or').icons.some(({ id }) => id === 'tb-treasure-chest'));
  assert.deepEqual(labels('cat or dog').slice(0, 5), labels('cat dog').slice(0, 5));
  assert.deepEqual(lost.map(icon => icon.label), []);
  const unfound = icons.filter(({ id, label }) => !searchIcons(label).icons.slice(0, 12).some(icon => icon.id === id));
  assert.deepEqual(unfound.map(icon => icon.label), []);
  assert.equal(searchIcons('rocket zebra').near, true);
});

test('la recherche française ne change pas', () => {
  assert.equal(searchInFrench('maison').icons[0].label, 'Maison');
  assert.ok(searchInFrench('ampoule').icons.every(icon => icon.french === undefined));
});

test('chaque émoji a un nom anglais, et se trouve en anglais comme en français', () => {
  const families = readEmojiFamilies(() => true);
  const names = read('words/emojis.json');
  const all = families.flatMap(({ emojis }) => emojis);
  assert.deepEqual(new Set(Object.keys(names)), new Set(all.map(({ emoji }) => emoji)));
  assert.deepEqual(families.map(({ label }) => label), ['Smileys and emotions', 'People and body', 'Animals and nature', 'Food and drink', 'Travel and places', 'Activities', 'Objects', 'Symbols', 'Flags']);
  assert.ok(all.every(({ label }) => /^[^a-zà-ÿ'"]/u.test(label)));
  for (const [query, label] of [['grinning', 'Grinning face'], ['party', 'Party popper'], ['cat', 'Cat'], ['chat', 'Cat'], ['pouce', 'Thumbs up'], ['drapeau brésil', 'Flag: Brazil']]) {
    assert.ok(findEmojis(query, families).slice(0, 12).some(emoji => emoji.label === label), `${query} : ${findEmojis(query, families).slice(0, 12).map(emoji => emoji.label)}`);
  }
});
