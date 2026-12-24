import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

test('visitor links are open by default behind the canonical HTTPS route, V13 and branch styles stay an explicit opt-in', () => {
  const template = JSON.parse(readFileSync(new URL('../../openshift/monapp-template.json', import.meta.url), 'utf8'));
  const deployment = template.objects.find(resource => resource.kind === 'Deployment');
  const env = deployment.spec.template.spec.containers.find(container => container.name === 'monapp').env;
  for (const [name, value] of Object.entries({ MONAPP_VISITOR_LINKS: '1', MONAPP_VISITOR_CONTRIBUTION: '1', MONAPP_VISITOR_HISTORY_V13_STYLES: '0', MONAPP_MIND_MAP_BRANCH_STYLES: '0' })) {
    assert.deepEqual(template.parameters.filter(item => item.name === name).map(parameter => parameter.value), [value]);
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
