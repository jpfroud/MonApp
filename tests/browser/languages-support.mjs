import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

const source = path => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const waiting = Object.keys(JSON.parse(source('src/i18n/pending.json'))).filter(path => path.startsWith('src/')).map(source).join('\n')
  .replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gmu, '').replace(/\b(?:t|tc|rich)\((?:'[^'\n]*', )?'[^'\n]*'/gu, '');
const phrases = new Set([...waiting.matchAll(/'([^'\n]+)'|"([^"\n]+)"|>([^<>{}]+)(?=[<{])/gu)].map(([, ...texts]) => texts.find(Boolean).trim().replace(/\s+/gu, ' ')));
const glued = [...waiting.matchAll(/`([^`$\n]*)\$\{/gu)].map(([, start]) => start).filter(start => start.length > 5);
/**
 * Ce qui se lit en français sans attendre une autre tranche : une phrase entière encore écrite en dur dans un fichier de `pending.json`
 * est mise de côté, et redevient une faute dès que ce fichier quitte la liste.
 */
export const overdue = found => found.filter(line => {
  const text = line.slice(line.indexOf(': ') + 2);
  const [first, ...rest] = text.split(' ');
  return !phrases.has(text) && !glued.some(start => text.startsWith(start)) && !(phrases.has(first) && phrases.has(rest.join(' ')));
});
export const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const shots = process.env.CANEVIF_SHOTS;
export const shoot = async (page, name) => { if (shots) await page.screenshot({ path: `${shots}/${test.info().project.name}-${page.viewportSize().width}-${name}.png` }); };

/** Textes visibles et noms accessibles qui se lisent comme du français, hors du contenu écrit par les personnes (`own`). */
export async function french(scope, own = []) {
  return scope.evaluate((root, own) => {
    const words = /[àâçéèêëîïôùûœ«»]|\b(le|la|les|un|une|des|du|de|et|ou|pour|dans|avec|votre|vos|vous|ce|cette|mon|mes|aucune?|tableaux?|salons?|espaces?|compte|partager|annuler|fermer|ajouter|choisir|retour|rechercher|nouveau|nouvelle|accueil|zones?|lien|personnes?|hier|voir|droit|droite|gauche|haut|bas|touche|maj|suppr|échap|entrée|groupes?|indisponible)\b|\p{L}’(?!(s|t|re|ll|ve|d|m)\b)\p{L}/iu;
    const found = new Set();
    const add = (text, from) => {
      let rest = text;
      for (const name of own) rest = rest.replaceAll(name, '');
      if (words.test(rest)) found.add(`${from}: ${text.trim().replace(/\s+/gu, ' ')}`);
    };
    const shown = element => element.checkVisibility({ visibilityProperty: true, opacityProperty: false });
    for (const element of [root, ...root.querySelectorAll('*')]) {
      if (!shown(element) || element.closest('[lang="fr"], script, style')) continue;
      for (const name of ['aria-label', 'title', 'placeholder', 'alt', 'aria-description', 'aria-roledescription', 'aria-valuetext', 'data-tooltip']) if (element.hasAttribute(name)) add(element.getAttribute(name), name);
      for (const node of element.childNodes) if (node.nodeType === Node.TEXT_NODE && node.data.trim()) add(node.data, element.tagName.toLowerCase());
    }
    return [...found];
  }, own);
}
/** Rien ne dépasse de la page, aucun bouton ne coupe son texte. */
export async function fits(page, scope) {
  expect.soft(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), `${page.url()} déborde`).toBeLessThanOrEqual(0);
  expect.soft(await scope.evaluate(root => [...root.querySelectorAll('button, a, label, h1, h2, h3, [role="tab"], [role="menuitem"]')]
    .filter(element => element.checkVisibility({ visibilityProperty: true }) && element.clientWidth > 24 && element.scrollWidth > element.clientWidth + 1
      && getComputedStyle(element).textOverflow !== 'ellipsis' && getComputedStyle(element).overflowX !== 'visible')
    .map(element => `${element.className} « ${element.textContent.trim().slice(0, 60)} » ${element.scrollWidth}/${element.clientWidth}`)), 'textes coupés').toEqual([]);
}
export const english = async page => { await page.context().addCookies([{ name: 'canevif_language', value: 'en', url: test.info().project.use.baseURL }]); };
export const reads = async (page, own, scope = page.locator('body')) => { expect.soft(await french(scope, own), `${page.url()} en anglais`).toEqual([]); await fits(page, scope); };
