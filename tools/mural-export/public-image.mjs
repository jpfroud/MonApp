import { lookup as systemLookup } from 'node:dns';
import { Agent, request } from 'node:https';
import { BlockList, isIP } from 'node:net';

const special4 = new BlockList();
for (const [address, prefix] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.31.196.0', 24], ['192.52.193.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['192.175.48.0', 24],
  ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4]]) special4.addSubnet(address, prefix, 'ipv4');
const global6 = new BlockList();
global6.addSubnet('2000::', 3, 'ipv6');
const special6 = new BlockList();
for (const [address, prefix] of [['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20]]) special6.addSubnet(address, prefix, 'ipv6');
const translated6 = new BlockList();
translated6.addSubnet('64:ff9b::', 96, 'ipv6');

/** Les 32 derniers bits d’une adresse IPv6, écrits comme une adresse IPv4. */
function embeddedIPv4(address) {
  const [high, low] = new URL(`http://[${address}]`).hostname.slice(1, -1).split('::').at(-1).split(':').slice(-2).map(part => Number.parseInt(part || '0', 16));
  const pair = low === undefined ? [0, high] : [high, low];
  return pair.flatMap(part => [part >> 8, part & 255]).join('.');
}

/** Une adresse d’Internet : ni cette machine, ni le réseau de l’organisation, ni une plage réservée. */
export function isPublicAddress(address) {
  const family = isIP(address);
  if (family === 4) return !special4.check(address, 'ipv4');
  if (family !== 6 || address.includes('%')) return false;
  // Un réseau IPv6 seul traduit les adresses IPv4 : c’est celle qui est visée qui compte.
  if (translated6.check(address, 'ipv6')) return isPublicAddress(embeddedIPv4(address));
  return global6.check(address, 'ipv6') && !special6.check(address, 'ipv6');
}

/**
 * Résolution utilisée par la connexion elle-même : l’adresse vérifiée est celle qui est jointe, sans seconde résolution.
 * Une seule adresse interdite suffit à refuser le nom.
 */
export function publicLookup(refused, resolve = systemLookup) {
  return (hostname, options, callback) => resolve(hostname, { ...options, all: true }, (error, addresses) => {
    if (error) return callback(error);
    if (!addresses.length || !addresses.every(({ address }) => isPublicAddress(address))) return callback(refused());
    if (options.all) return callback(null, addresses);
    callback(null, addresses[0].address, addresses[0].family);
  });
}

/**
 * Demande une image sans suivre de redirection. Son propre agent se connecte toujours directement : un proxy résoudrait le nom
 * à notre place, et le contrôle ne prouverait plus rien.
 */
export function requestPublicImage(url, { signal, refused, resolve }) {
  const agent = new Agent({ keepAlive: false, lookup: publicLookup(refused, resolve) });
  return new Promise((ready, fail) => {
    request(url, { agent, signal, headers: { Accept: 'image/*', 'Accept-Encoding': 'identity' } }, message => ready({
      status: message.statusCode, ok: message.statusCode === 200,
      headers: { get: name => message.headers[name] ?? null },
      body: Object.assign(message, { cancel: async () => { message.destroy(); } }),
    })).once('error', fail).end();
  });
}
