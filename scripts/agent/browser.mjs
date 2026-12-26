// Ouvre Canevif dans Chromium pour regarder un écran ou rejouer un geste.
// Compte et données inventés, serveur jetable de scripts/agent/serve.sh, captures dans .local/shots.
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const installed = '/opt/pw-browsers/chromium';
export const base = process.env.BASE ?? 'http://127.0.0.1:4300';
export const shots = fileURLToPath(new URL('../../.local/shots/', import.meta.url));

export async function start({ width = 1440, height = 900, scale = 1 } = {}) {
  mkdirSync(shots, { recursive: true });
  const browser = await chromium.launch(existsSync(installed) ? { executablePath: installed } : {});
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: scale, locale: 'fr-FR', baseURL: base });
  const page = await context.newPage();
  page.setDefaultTimeout(2500);
  page.on('pageerror', error => console.log('ERREUR DE PAGE', error.message));
  const response = await page.request.post('/api/auth/register', {
    data: { name: 'Camille Martin', email: `${randomUUID()}@example.test`, password: `Qa-${randomUUID()}` },
  });
  if (response.status() !== 201) throw new Error(`Inscription refusée : ${response.status()}`);
  return { browser, context, page };
}

export async function board(page, name = 'Atelier produit') {
  const response = await page.request.post('/api/boards', { data: { name } });
  const { id } = (await response.json()).board;
  await page.goto(`/?board=${id}`);
  await page.locator('#connection-status').filter({ hasText: 'En direct' }).waitFor({ timeout: 10_000 });
  return id;
}

export const shot = (page, name) => page.screenshot({ path: `${shots}${name}.png` });

// Crée des objets par la connexion temps réel du membre connecté, dans l’ordre donné.
export const seed = (page, boardId, objects) => page.evaluate(async ({ boardId, objects }) => {
  const url = new URL(`/api/boards/${boardId}/live`, location.href);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  const socket = new WebSocket(url);
  const operations = objects.map(object => ({ id: crypto.randomUUID(), kind: 'create', object }));
  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Création trop longue')), 8000);
      let at = 0;
      let draftScope;
      const next = () => {
        if (at < operations.length) socket.send(JSON.stringify({ type: 'op', draftScope, op: operations[at] }));
        else { clearTimeout(timer); resolve(); }
      };
      socket.addEventListener('message', ({ data }) => {
        const entry = JSON.parse(data);
        if (entry.type === 'snapshot') { draftScope = entry.draftScope; next(); return; }
        if (entry.type === 'error') { clearTimeout(timer); reject(new Error(`${entry.code} ${JSON.stringify(operations[at].object)}`)); return; }
        const done = entry.type === 'ops' ? entry.operations : entry.type === 'op' ? [entry] : [];
        for (const { op } of done) if (op.id === operations[at]?.id) { at += 1; next(); }
      });
    });
  } finally { socket.close(); }
}, { boardId, objects });
