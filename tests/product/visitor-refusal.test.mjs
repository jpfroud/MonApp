import assert from 'node:assert/strict';
import test from 'node:test';
import { installationRefusal } from '../../src/sharing/visitor-refusal.ts';

test('without HTTPS, the refusal names HTTPS ; with it, it names the option', () => {
  assert.match(installationRefusal('http:'), /demandent HTTPS/u);
  assert.doesNotMatch(installationRefusal('https:'), /HTTPS/u);
  assert.match(installationRefusal('https:'), /Fermé sur cette installation/u);
});
