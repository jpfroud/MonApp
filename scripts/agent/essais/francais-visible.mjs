// Les textes visibles et les noms accessibles qui se lisent comme du français, hors du contenu écrit par les personnes (« own »).
// Même règle que tests/browser/languages-support.mjs, qui ne se charge que dans un parcours Playwright.
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../../../tests/browser/languages-support.mjs', import.meta.url), 'utf8');
const body = source.slice(source.indexOf('return scope.evaluate((root, own) => {') + 'return scope.evaluate('.length, source.indexOf('  }, own);') + 3);
const find = new Function(`return ${body}`)();
export const french = (scope, own = []) => scope.evaluate(find, own);
