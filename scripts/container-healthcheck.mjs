import { get } from 'node:http';

const publicOrigin = process.env.MONAPP_PUBLIC_ORIGIN;
const headers = publicOrigin ? { Host: new URL(publicOrigin).host } : {};
const request = get({
  hostname: '127.0.0.1',
  port: Number(process.env.PORT ?? 4173),
  path: process.env.MONAPP_ROLLING === '1' ? '/api/ready' : '/api/health',
  headers,
}, response => {
  response.resume();
  if (response.statusCode !== 200) process.exitCode = 1;
});
request.setTimeout(4_000, () => {
  process.exitCode = 1;
  request.destroy();
});
request.on('error', () => { process.exitCode = 1; });
