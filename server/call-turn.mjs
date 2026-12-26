import { createHmac } from 'node:crypto';

const credentialLifetimeSeconds = 15 * 60;
const renewalLeadMs = 3 * 60_000;
const relayUrl = /^(turns?):(\[[0-9a-f:.]+\]|[a-z0-9.-]+)(?::([1-9][0-9]{0,4}))?(?:\?transport=(udp|tcp))?$/iu;

function validUrl(value) {
  const match = relayUrl.exec(value);
  if (!match) return false;
  const [, scheme, hostname, port, transport] = match;
  if ((port && Number(port) > 65535) || (scheme.toLowerCase() === 'turns' && transport?.toLowerCase() === 'udp')) return false;
  try {
    return Boolean(new URL('http://' + hostname).hostname);
  } catch {
    return false;
  }
}

export function callTurnCredentials(env) {
  const configuredUrls = env.CANEVIF_CALL_TURN_URLS;
  const secret = env.CANEVIF_CALL_TURN_SECRET;
  if (!configuredUrls && !secret) return undefined;
  const urls = configuredUrls?.split(',').map(url => url.trim()) ?? [];
  if (urls.length < 1 || urls.length > 4 || new Set(urls).size !== urls.length
    || urls.some(url => url.length > 320 || !validUrl(url)) || typeof secret !== 'string' || !/^[A-Za-z0-9_-]{32,128}$/u.test(secret)) {
    throw new Error('CANEVIF_CALL_TURN_URLS et CANEVIF_CALL_TURN_SECRET nécessitent une configuration TURN valide.');
  }
  return (participantScope, now, validUntil) => {
    const currentSecond = Math.floor(now / 1000);
    const expires = Math.min(currentSecond + credentialLifetimeSeconds, Math.floor(validUntil / 1000));
    if (expires <= currentSecond) return undefined;
    const label = createHmac('sha256', secret).update('canevif-turn-user\0').update(participantScope).digest('hex').slice(0, 32);
    const username = expires + ':' + label;
    const credential = createHmac('sha1', secret).update(username).digest('base64');
    return { expiresAt: expires * 1000, renewAt: Math.max(now + 5_000, expires * 1000 - renewalLeadMs), parameters: { urls, username, credential } };
  };
}
