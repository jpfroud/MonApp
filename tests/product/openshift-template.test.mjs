import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

test('anonymous visitor links are an explicit opt-in behind the canonical HTTPS route', () => {
  const template = JSON.parse(readFileSync(new URL('../../openshift/monapp-template.json', import.meta.url), 'utf8'));
  const deployment = template.objects.find(resource => resource.kind === 'Deployment');
  const env = deployment.spec.template.spec.containers.find(container => container.name === 'monapp').env;
  for (const name of ['MONAPP_VISITOR_LINKS', 'MONAPP_VISITOR_CONTRIBUTION', 'MONAPP_VISITOR_HISTORY_V13_STYLES', 'MONAPP_MIND_MAP_BRANCH_STYLES']) {
    assert.deepEqual(template.parameters.filter(item => item.name === name).map(parameter => parameter.value), ['0']);
    assert.deepEqual(env.filter(entry => entry.name === name), [{ name, value: '${' + name + '}' }]);
  }
  assert.equal(env.find(entry => entry.name === 'MONAPP_PUBLIC_ORIGIN').value, 'https://${ROUTE_HOST}');
  assert.equal(env.find(entry => entry.name === 'MONAPP_SECURE_COOKIES').value, '1');
});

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
