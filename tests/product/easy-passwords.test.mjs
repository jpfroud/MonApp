import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { isEasyPassword } from '../../server/easy-passwords.mjs';
import { request, startServer, temporaryDatabase } from './support.mjs';

const own = ['jean.dupont@example.test', 'Jean Dupont'];
// Ces exemples sont des mots de passe refusés : aucun n’ouvre quoi que ce soit.
const easy = ['password', 'Password1!', 'P@ssw0rd', '12345678', '987654321', 'aaaaaaaa', 'abcabcabc', 'azertyuiop', 'Azerty123', 'qwerty123', '1q2w3e4r', 'motdepasse',
  'Soleil2024!', 'iloveyou', 'jean.dupont', 'Dupont2024', '19841984', '20240101', 'abcdefgh1'];

test('the passwords tried first are recognised, and the others are left to the person', () => {
  for (const password of easy) assert.equal(isEasyPassword(password, own), true, password);
  for (const password of ['tasse nuage vélo', 'motherboard9', 'dupontel-rouge', 'correcthorse', '7391846205', 'passionfruit88', `Qa-${randomUUID()}`, '密码很长的一个句子']) {
    assert.equal(isEasyPassword(password, own), false, password);
  }
  const started = performance.now();
  for (const password of ['é'.repeat(256), ' '.repeat(256), '!'.repeat(255) + 'a', '-a'.repeat(128)]) isEasyPassword(password, [`${'a.'.repeat(120)}b@example.test`, 'a'.repeat(100)]);
  assert.ok(performance.now() - started < 200);
});

test('a new password must not be one of them; signing in asks nothing more', async t => {
  const { path, close } = await temporaryDatabase();
  const app = await startServer(path, { authRateLimit: true });
  t.after(async () => { await app.close(); await close(); });
  const [email, name] = [`${randomUUID()}@example.test`, 'Zélie Marchand'];
  const register = password => request(app.url, '/api/auth/register', { method: 'POST', body: { name, email, password } });
  for (const password of ['azertyuiop', 'marchand1']) {
    const refused = await register(password);
    assert.deepEqual([refused.status, refused.data.code], [400, 'password_too_easy']);
  }
  const chosen = `Qa-${randomUUID()}`;
  const { status, cookie, data } = await register(chosen);
  assert.equal(status, 201);
  const change = newPassword => request(app.url, '/api/auth/password', { method: 'PUT', cookie, headers: { 'X-Canevif-Account': data.user.id }, body: { currentPassword: chosen, newPassword } });
  assert.equal((await change('marchand1')).data.code, 'password_too_easy');
  assert.equal((await change(`Qa-${randomUUID()}`)).status, 200);
  // Un compte d’avant garde son mot de passe : l’essai est refusé parce qu’il est faux, pas parce qu’il est facile.
  assert.equal((await request(app.url, '/api/auth/login', { method: 'POST', body: { email, password: 'azertyuiop' } })).data.code, 'invalid_credentials');
});

test('only an encrypted page asks the browser to cut it off from the site that opened it', async t => {
  const { path, close } = await temporaryDatabase();
  const [clear, secure] = [await startServer(path), await startServer(path, { secureCookies: true })];
  t.after(async () => { await clear.close(); await secure.close(); await close(); });
  const policy = async ({ url }) => (await fetch(`${url}/api/health`)).headers.get('cross-origin-opener-policy');
  assert.equal(await policy(clear), null);
  assert.equal(await policy(secure), 'same-origin-allow-popups');
});
