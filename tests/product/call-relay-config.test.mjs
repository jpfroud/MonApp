import assert from 'node:assert/strict';
import { test } from 'node:test';
import { relayConfigForPod } from '../../kubernetes/components/appels/group-call-init.mjs';

test('only a loopback, single-instance JSON config can reach LiveKit', () => {
  const config = { port: 7880, bind_addresses: ['127.0.0.1'], rtc: { tcp_port: 0 }, keys: { fixture: 'f'.repeat(32) } };
  const prepared = relayConfigForPod(JSON.stringify(config));
  assert.deepEqual(JSON.parse(prepared), { ...config, room: { auto_create: false } });
  const invalid = [
    undefined, 'port: 7880\nbind_addresses: [127.0.0.1]', JSON.stringify({ ...config, port: 7881 }),
    ...[undefined, [], ['0.0.0.0'], ['127.0.0.1', '0.0.0.0']].map(bind => JSON.stringify({ ...config, bind_addresses: bind })),
    JSON.stringify({ ...config, redis: { address: 'synthetic.test:6379' } }),
    JSON.stringify({ ...config, room: { auto_create: true } }),
  ];
  for (const value of invalid) {
    assert.equal(relayConfigForPod(value), '{"bind_addresses": [\n');
  }
});
