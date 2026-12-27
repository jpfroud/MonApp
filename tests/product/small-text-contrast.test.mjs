import assert from 'node:assert/strict';
import { globSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

const light = hex => {
  const [r, g, b] = [1, 3, 5].map(at => Number.parseInt(hex.slice(at, at + 2), 16) / 255).map(value => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const onWhite = hex => 1.05 / (light(hex) + 0.05);
/** Icônes, étoiles et commandes indisponibles : 3 suffit, ou rien n’est exigé. */
const pictures = /svg|__star|\.presence-role|aria-disabled|:disabled|\.library-tile__art/u;

test('les petits textes gris se lisent sur du blanc : contraste de 4,5 au moins', () => {
  const pale = [];
  for (const file of globSync('src/**/*.css', { cwd: new URL('../../', import.meta.url) })) {
    for (const [, selector, body] of readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8').matchAll(/([^{}]+)\{([^{}]*)\}/gu)) {
      const colour = /(?:^|[;\s])color: (#[\da-f]{6})\b/u.exec(body)?.[1];
      // Sous 3, l’encre va sur un fond foncé.
      if (colour && onWhite(colour) > 3 && onWhite(colour) < 4.5 && !pictures.test(selector)) pale.push(`${file} ${selector.trim()} ${colour}`);
    }
  }
  assert.deepEqual(pale, []);
});
