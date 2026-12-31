#!/usr/bin/env node
// Photographie des modèles livrés, ouverts sur un vrai tableau, en français et en anglais, pour les relire à l’œil.
// node scripts/templates/captures.mjs <dossier> [nom…]     serveur jetable : scripts/agent/serve.sh restart
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { readTemplateCatalog } from '../../server/template-catalog.mjs';
import { sceneBounds } from '../../server/shape-rotation.mjs';

const [folder, ...wanted] = process.argv.slice(2);
if (!folder) throw new Error('Indiquez le dossier où ranger les captures.');
const baseURL = process.env.BASE ?? 'http://127.0.0.1:4300';
const installed = '/opt/pw-browsers/chromium';
const languages = { fr: 'fr-FR', en: 'en-US' };
const slugs = readTemplateCatalog().map(({ id, payload }) => ({ slug: id.slice('canevif.'.length), box: sceneBounds(JSON.parse(payload).objects) }))
  .filter(({ slug }) => !wanted.length || wanted.includes(slug));
const left = 90, top = 70, width = 1440, height = 1000;

mkdirSync(folder, { recursive: true });
const browser = await chromium.launch(existsSync(installed) ? { executablePath: installed } : {});
const failures = [];
try {
  await Promise.all(Object.entries(languages).flatMap(([language, locale]) => [0, 1, 2].map(async third => {
    const context = await browser.newContext({ baseURL, locale, viewport: { width, height }, reducedMotion: 'reduce' });
    const page = await context.newPage();
    // Les demandes d’un compte sont comptées : un compte neuf tous les quinze modèles.
    let headers;
    const mine = slugs.filter((_, index) => index % 3 === third);
    for (const [index, { slug, box }] of mine.entries()) {
      if (index % 15 === 0) {
        await context.clearCookies();
        await page.request.post('/api/auth/register', { data: { name: 'Camille', email: `${randomUUID()}@example.test`, password: randomUUID() } });
        const { user } = await (await page.request.get('/api/auth/me')).json();
        headers = { 'X-Canevif-Account': user.id, 'X-Canevif-Language': language };
      }
      const made = await page.request.post(`/api/templates/canevif.${slug}/boards`, { data: { name: slug }, headers });
      if (!made.ok()) { failures.push(`${slug} (${language}) : ${made.status()}`); continue; }
      const { board } = await made.json();
      const zoom = Math.min((width - left - 40) / box.w, (height - top - 90) / box.h);
      await page.request.put(`/api/boards/${board.id}/start-view`, { data: { x: box.x + box.w / 2 - (left - 40) / 2 / zoom, y: box.y + box.h / 2 + 10 / zoom, zoom } });
      await page.goto(`/?board=${board.id}`);
      await page.locator('#connection-status').filter({ hasText: /En direct|Live/u }).waitFor({ timeout: 15_000 });
      await page.waitForTimeout(300);
      await page.screenshot({ path: `${folder}/${slug}.${language}.png` });
    }
    await context.close();
  })));
} finally { await browser.close(); }
if (failures.length) { console.error(failures.join('\n')); process.exitCode = 1; }
