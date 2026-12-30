import { expect, test } from '@playwright/test';
import { registerByApi } from './support.mjs';

test.use({ serviceWorkers: 'block' });
const refusals = { suspended: 'Demandez d’abord votre réactivation', reserved: 'doit d’abord autoriser cette association' };

for (const [state, text] of Object.entries(refusals)) for (const connected of [true, false]) test(`association refusée (${state}), ${connected ? 'compte ouvert' : 'sans session'} : la page dit quoi demander`, async ({ page }) => {
  if (connected) await registerByApi(page, 'Zoé Refusée');
  await page.goto(`/?oidc=${state}`);
  await expect(page.getByRole('alert').filter({ hasText: text })).toBeVisible();
  // Le motif ne reste pas dans l’adresse.
  await expect.poll(() => new URL(page.url()).searchParams.has('oidc')).toBe(false);
});
