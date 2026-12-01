import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

test('the OpenShift route provides an explicit empty response array and preserves request header actions', () => {
  const template = JSON.parse(readFileSync(new URL('../../openshift/monapp-template.json', import.meta.url), 'utf8'));
  const route = template.objects.find(resource => resource.kind === 'Route');
  assert.equal(route.apiVersion, 'route.openshift.io/v1');
  assert.equal(route.metadata.annotations['haproxy.router.openshift.io/set-forwarded-headers'], 'replace');
  assert.deepEqual(route.spec.httpHeaders.actions, {
    response: [],
    request: [
      { name: 'Forwarded', action: { type: 'Delete' } },
      { name: 'X-Real-IP', action: { type: 'Delete' } },
    ],
  });
});
