import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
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
const { findEmojis, readEmojiFamilies } = await import('../../src/emoji/emojis.ts');
const { tonedEmoji } = await import('../../src/emoji/skin-tone.ts');
hook.deregister();

const families = readEmojiFamilies(() => true);
const all = families.flatMap(({ emojis }) => emojis);

test('tout Unicode est là, une fois, avec un nom français', () => {
  assert.equal(families.length, 9);
  assert.ok(all.length > 1900, String(all.length));
  assert.equal(new Set(all.map(({ emoji }) => emoji)).size, all.length);
  assert.ok(all.every(({ label }) => /^[\p{Lu}\p{N}«(#*]/u.test(label)), all.find(({ label }) => !/^[\p{Lu}\p{N}«(#*]/u.test(label))?.label);
});

test('la recherche comprend le français et l’anglais, sans accent, et met le mot entier devant', () => {
  const first = query => findEmojis(query, families).slice(0, 40).map(({ emoji }) => emoji);
  for (const [query, expected] of [['coeur', '❤️'], ['cœur', '❤️'], ['heart', '❤️'], ['HEART', '❤️'], ['idée', '💡'], ['rocket', '🚀'], ['fusee', '🚀'],
    ['pouce haut', '👍'], ['thumbs up', '👍'], ['france', '🇫🇷'], ['pizza', '🍕'], ['bravo', '👏']]) {
    assert.ok(first(query).includes(expected), `${query} : ${first(query).join(' ')}`);
  }
  assert.equal(first('coeur')[0], '💘');
  assert.ok(first('coeur').indexOf('❤️') < first('coeur').indexOf('🥰'));
  assert.deepEqual(first('zzzzqx'), []);
});

test('ce que le poste ne sait pas dessiner n’est pas proposé', () => {
  const none = readEmojiFamilies(() => false);
  assert.ok(none.at(-1).emojis.some(({ emoji }) => emoji === '🇧🇪'), 'les drapeaux ont leur dessin, même sous Windows');
  assert.ok(none.flatMap(({ emojis }) => emojis).every(({ version }) => version <= 17));
  const newest = Math.max(...all.map(({ version }) => version));
  const before = readEmojiFamilies(emoji => all.find(entry => entry.emoji === emoji)?.version !== newest);
  assert.equal(before.flatMap(({ emojis }) => emojis).length, all.filter(({ version }) => version !== newest).length);
});

test('la teinte suit chaque main et chaque personne, pas la poignée de main qui les unit', () => {
  assert.equal(tonedEmoji('👍', 0), '👍');
  assert.equal(tonedEmoji('👍', 5), '👍🏿');
  assert.equal(tonedEmoji('✌️', 1), '✌🏻');
  assert.equal(tonedEmoji('👩‍💻', 3), '👩🏽‍💻');
  assert.equal(tonedEmoji('🧑‍🤝‍🧑', 4), '🧑🏾‍🤝‍🧑🏾');
  assert.equal(tonedEmoji('🤝', 2), '🤝🏼');
});

test('la licence des noms accompagne l’application', () => {
  const notice = readFileSync(new URL('../../public/licenses/emojibase-data-18.0.0.txt', import.meta.url), 'utf8');
  assert.match(notice, /Miles Johnson/u);
  assert.match(notice, /UNICODE LICENSE V3/u);
});
