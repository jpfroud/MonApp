import { setTimeout as pause } from 'node:timers/promises';
import { requestPublicImage } from './public-image.mjs';

export const muralOrigins = Object.freeze({ public: 'https://app.mural.co', enterprise: 'https://api.mural.co' });
const jsonLimit = 64 * 1024 * 1024;
const imageLimit = 25 * 1024 * 1024;
const requestTimeout = 60_000;
const attempts = 6;
// 25 demandes par personne et par seconde sont permises : rester nettement en dessous.
const spacing = 100;
const longestWait = 120_000;

/** Message sans adresse, sans en-tête et sans corps de réponse : il peut finir dans un journal. */
export class MuralError extends Error {
  constructor(message, { status, code } = {}) {
    super(message);
    this.name = 'MuralError';
    this.status = status;
    this.code = code;
  }
}

const isLoopback = url => url.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);

/** L’accès n’est envoyé qu’à Mural, ou à un serveur d’essai sur cette machine. */
export function apiOrigin(value, expected) {
  if (value === undefined) return expected;
  let url;
  try { url = new URL(value); } catch { url = undefined; }
  if (!url || url.origin !== expected && !isLoopback(url)) throw new MuralError('L’adresse de l’API doit être celle de Mural, ou un serveur d’essai local.');
  return url.origin;
}

async function limitedBytes(response, limit) {
  if (Number(response.headers.get('content-length')) > limit) throw new MuralError('Réponse trop volumineuse.', { code: 'TOO_LARGE' });
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body ?? []) {
    size += chunk.byteLength;
    if (size > limit) throw new MuralError('Réponse trop volumineuse.', { code: 'TOO_LARGE' });
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

/** Attente demandée par Mural, en millisecondes. L’en-tête porte une date Unix ; la documentation ne dit pas si elle est en secondes. */
function untilReset(headers, now) {
  const resets = ['x-ratelimit-reset', 'x-ratelimit-app-reset'].filter(name => headers.get(name.replace('reset', 'remaining')) === '0')
    .map(name => Number(headers.get(name))).filter(value => Number.isFinite(value) && value > 0)
    .map(value => (value > 1e11 ? value : value * 1000) - now);
  return resets.length ? Math.max(...resets) : undefined;
}

export function createMuralClient({ origin, authorization, renew, wait = pause, now = Date.now, resolve }) {
  let next = 0;

  async function turn() {
    const delay = next - now();
    next = Math.max(now(), next) + spacing;
    if (delay > 0) await wait(delay);
  }

  /** Une demande, reprise après une limite, une coupure ou une panne passagère. */
  async function send(ask, limit, { tries = attempts, renew: renewAccess } = {}) {
    let renewed = false;
    for (let attempt = 1; ; attempt += 1) {
      await turn();
      let response;
      let failure;
      try {
        response = await ask(AbortSignal.timeout(requestTimeout));
        if (response.ok) return { response, bytes: await limitedBytes(response, limit) };
      } catch (error) {
        if (error instanceof MuralError) throw error;
        failure = new MuralError('Mural n’a pas répondu.', { code: 'NETWORK' });
      }
      if (response) {
        const { status } = response;
        await response.body?.cancel().catch(() => {});
        if (status === 401 && renewAccess && !renewed) {
          renewed = true;
          await renewAccess();
          continue;
        }
        failure = new MuralError(`Mural a répondu ${status}.`, { status });
        if (status !== 429 && status < 500) throw failure;
      }
      if (attempt >= tries) throw failure;
      const asked = response?.status === 429 ? untilReset(response.headers, now()) : undefined;
      await wait(Math.min(longestWait, Math.max(asked ?? 0, 500 * 2 ** (attempt - 1))));
    }
  }

  async function json(path, query = {}) {
    const url = new URL(path, origin);
    for (const [key, value] of Object.entries(query)) if (value !== undefined) url.searchParams.set(key, value);
    // Une redirection ferait suivre l’accès ailleurs : elle est refusée.
    const { bytes } = await send(signal => fetch(url, { headers: { Authorization: authorization(), Accept: 'application/json' }, redirect: 'error', signal }), jsonLimit, { renew });
    try { return JSON.parse(bytes.toString('utf8')); }
    catch { throw new MuralError('Réponse illisible.', { code: 'INVALID_JSON' }); }
  }

  return {
    json,
    /** Toutes les pages d’une liste. */
    async* pages(path, { query = {}, items = 'value', token = 'next', parameter = 'next', most = 100_000 } = {}) {
      let count = 0;
      const seen = new Set();
      let cursor;
      do {
        const page = await json(path, { ...query, [parameter]: cursor });
        if (!Array.isArray(page?.[items])) throw new MuralError('Réponse inattendue.', { code: 'UNEXPECTED' });
        count += page[items].length;
        if (count > most || seen.size > 10_000) throw new MuralError('Liste trop longue.', { code: 'TOO_LARGE' });
        yield* page[items];
        cursor = typeof page[token] === 'string' && page[token] ? page[token] : undefined;
        if (cursor && seen.has(cursor)) throw new MuralError('Mural renvoie toujours la même page.', { code: 'UNEXPECTED' });
        seen.add(cursor);
      } while (cursor);
    },
    /** Une image, demandée sans l’accès : son adresse vient du contenu du tableau. Un refus ne concerne pas l’accès : il n’est pas renouvelé. */
    async image(address) {
      let url;
      try { url = new URL(address); } catch { throw new MuralError('Adresse d’image illisible.', { code: 'IMAGE_ADDRESS' }); }
      const local = isLoopback(new URL(origin)) && isLoopback(url);
      if (!local && (url.protocol !== 'https:' || url.username || url.password || !isPublicHost(url.hostname))) {
        throw new MuralError('Adresse d’image refusée.', { code: 'IMAGE_ADDRESS' });
      }
      const refused = () => new MuralError('Adresse d’image refusée : elle désigne une machine interne.', { code: 'IMAGE_ADDRESS' });
      const { bytes } = await send(signal => local ? fetch(url, { headers: { Accept: 'image/*' }, redirect: 'error', signal })
        : requestPublicImage(url, { signal, refused, resolve }), imageLimit, { tries: 3 });
      const extension = imageExtension(bytes);
      if (!extension) throw new MuralError('Ce fichier n’est pas une image reconnue.', { code: 'IMAGE_TYPE' });
      return { bytes, extension };
    },
  };
}

/** Un nom de domaine ordinaire : ni adresse chiffrée, ni nom propre au réseau interne. */
function isPublicHost(hostname) {
  return /^(?:[a-z\d-]+\.)+[a-z][a-z\d-]+$/iu.test(hostname) && !/\.(?:local|localhost|internal|intranet|lan|home|corp|arpa)$/iu.test(hostname);
}

export function imageExtension(bytes) {
  const ascii = (start, end) => bytes.toString('latin1', start, end);
  if (ascii(0, 8) === '\x89PNG\r\n\x1a\n') return 'png';
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpg';
  if (/^GIF8[79]a$/u.test(ascii(0, 6))) return 'gif';
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'webp';
  if (ascii(4, 12) === 'ftypavif') return 'avif';
  return undefined;
}
