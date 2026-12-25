import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const fixture = mkdtempSync(join(tmpdir(), 'canevif-compose-'));
const empty = join(fixture, 'empty.env');
const path = join(fixture, 'secret-fixture');
const marker = randomUUID();
const profile = {
  CANEVIF_IMAGE: 'canevif:fixture',
  CANEVIF_PUBLIC_ORIGIN: 'https://board.example.test',
  CANEVIF_OIDC_ISSUER: 'https://login.example.test/organization',
  CANEVIF_OIDC_CLIENT_ID: 'client-fixture',
  CANEVIF_OIDC_SECRET_PATH: path,
};

function render(values, required = true) {
  const env = { ...process.env };
  for (const key of Object.keys(env)) {
    if (/^(CANEVIF|COMPOSE|CANEVIF)_/i.test(key)) delete env[key];
  }
  const args = ['compose', '--env-file', empty, '-p', 'canevif-oidc-fixture', '-f', 'compose.yaml', '-f', 'compose.oidc.yaml'];
  const run = spawnSync('docker', [...args, 'config', '--format', 'json'], {
    env: { ...env, ...values }, cwd: root, encoding: 'utf8', windowsHide: true,
  });
  if (run.error) throw run.error;
  assert.ok(!run.stdout.includes(marker) && !run.stderr.includes(marker));
  if (!required) {
    assert.notEqual(run.status, 0);
    return;
  }
  assert.equal(run.status, 0, 'Le rendu Docker Compose doit réussir.');
  return JSON.parse(run.stdout);
}

try {
  writeFileSync(empty, '', { flag: 'wx' });
  writeFileSync(path, marker, { mode: 0o600, flag: 'wx' });
  for (const options of [
    {},
    { CANEVIF_OIDC_AUTO_LOGIN: '0' },
    { CANEVIF_OIDC_AUTO_LOGIN: '1' },
    { CANEVIF_ORGANIZATION_SSO_RUNTIME: '1' },
    { CANEVIF_PASSWORD_REGISTRATION: '0' },
    { CANEVIF_ORGANIZATION_SSO_RUNTIME: '1', CANEVIF_OIDC_AUTO_LOGIN: '1' },
  ]) {
    const config = render({ ...profile, ...options });
    const service = config.services.canevif;
    assert.equal(service.build, undefined);
    assert.equal(service.image, profile.CANEVIF_IMAGE);
    assert.equal(service.pull_policy, 'never');
    assert.equal(service.read_only, true);
    assert.deepEqual(service.cap_drop, ['ALL']);
    assert.deepEqual(service.security_opt, ['no-new-privileges:true']);
    assert.equal(service.ports.length, 1);
    assert.equal(service.ports[0].host_ip, '127.0.0.1');
    assert.equal(service.ports[0].target, 4173);
    assert.equal(service.volumes[0].target, '/var/lib/canevif');
    assert.deepEqual(service.environment, {
      CANEVIF_SECURE_COOKIES: '1', CANEVIF_PUBLIC_ORIGIN: profile.CANEVIF_PUBLIC_ORIGIN,
      CANEVIF_OIDC_ISSUER: profile.CANEVIF_OIDC_ISSUER, CANEVIF_OIDC_CLIENT_ID: profile.CANEVIF_OIDC_CLIENT_ID,
      CANEVIF_OIDC_CLIENT_SECRET_FILE: '/run/secrets/canevif-oidc',
      CANEVIF_OIDC_AUTO_LOGIN: options.CANEVIF_OIDC_AUTO_LOGIN ?? '0',
      CANEVIF_ORGANIZATION_SSO_RUNTIME: options.CANEVIF_ORGANIZATION_SSO_RUNTIME ?? '0',
      CANEVIF_PASSWORD_REGISTRATION: options.CANEVIF_PASSWORD_REGISTRATION ?? '1',
    });
    assert.equal(service.secrets.length, 1);
    assert.equal(service.secrets[0].source, 'canevif-oidc');
    assert.equal(resolve(config.secrets['canevif-oidc'].file), resolve(path));
  }
  // Do not turn invalid settings into a default. The server rejects them on startup.
  for (const value of ['', 'true']) {
    const config = render({ ...profile, CANEVIF_OIDC_AUTO_LOGIN: value });
    assert.equal(config.services.canevif.environment.CANEVIF_OIDC_AUTO_LOGIN, value);
  }
  for (const key of Object.keys(profile)) render({ ...profile, [key]: '' }, false);
  console.log('Docker Compose OIDC · 6 rendus validés, 2 valeurs invalides conservées pour validation au démarrage et 5 configurations incomplètes refusées.');
} finally {
  rmSync(fixture, { recursive: true, force: true });
}
