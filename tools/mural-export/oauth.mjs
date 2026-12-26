import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { createServer } from 'node:http';
import { MuralError } from './client.mjs';

const scopes = ['identity:read', 'workspaces:read', 'rooms:read', 'users:read', 'murals:read'];
const authorizationPath = '/api/public/v1/authorization/oauth2/';
const signInTimeout = 10 * 60_000;

/** Accès gardé en mémoire seulement : il n’est ni écrit, ni affiché. Il expire après quinze minutes et se renouvelle seul. */
export function createAccess({ origin, clientId, clientSecret, redirectUri }) {
  let access;
  let refresh;

  async function request(fields) {
    let response;
    let body;
    try {
      response = await fetch(new URL(`${authorizationPath}token`, origin), {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(30_000),
        body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, ...fields }),
      });
      body = await response.json();
    } catch { throw new MuralError('La connexion à Mural a échoué.', { code: 'SIGN_IN' }); }
    if (!response.ok || typeof body?.access_token !== 'string') throw new MuralError('Mural a refusé la connexion.', { status: response.status, code: 'SIGN_IN' });
    access = body.access_token;
    if (typeof body.refresh_token === 'string') refresh = body.refresh_token;
  }

  return {
    authorization: () => `Bearer ${access}`,
    async renew() {
      if (!refresh) throw new MuralError('L’accès à Mural a expiré. Relancez l’outil : il reprendra où il s’est arrêté.', { code: 'SIGN_IN' });
      await request({ grant_type: 'refresh_token', refresh_token: refresh });
    },
    /** Ouvre la page de Mural dans le navigateur de la personne et attend son retour sur cette machine. */
    async signIn(show) {
      const callback = new URL(redirectUri);
      const state = randomBytes(24).toString('base64url');
      const page = new URL(authorizationPath, origin);
      page.search = new URLSearchParams({ client_id: clientId, redirect_uri: redirectUri, scope: scopes.join(' '), state, response_type: 'code' });
      const digest = value => createHash('sha256').update(value).digest();
      const code = await new Promise((resolve, reject) => {
        const handle = (request, response) => {
          let url;
          try { url = new URL(request.url, callback.origin); } catch { url = undefined; }
          const valid = url && request.method === 'GET' && url.pathname === callback.pathname
            && timingSafeEqual(digest(url.searchParams.get('state') ?? ''), digest(state));
          response.writeHead(valid ? 200 : 404, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', Connection: 'close' });
          response.end(valid ? 'Vous pouvez fermer cette page et revenir à l’outil.' : 'Page inconnue.');
          if (!valid) return;
          const received = url.searchParams.get('code');
          finish(received ? undefined : new MuralError('L’accès n’a pas été accordé.', { code: 'SIGN_IN' }), received);
        };
        // « localhost » désigne l’une ou l’autre adresse : tenir les deux empêche un autre programme d’y recevoir le retour.
        const servers = ['127.0.0.1', '::1'].map(host => ({ host, server: createServer(handle) }));
        const timer = setTimeout(() => finish(new MuralError('Aucune connexion reçue après dix minutes.', { code: 'SIGN_IN' })), signInTimeout);
        function finish(error, value) {
          clearTimeout(timer);
          for (const { server } of servers) if (server.listening) server.close();
          if (error) reject(error);
          else resolve(value);
        }
        Promise.all(servers.map(({ host, server }) => new Promise((ready, refuse) => {
          server.once('error', error => host === '::1' && ['EADDRNOTAVAIL', 'EAFNOSUPPORT'].includes(error.code) ? ready() : refuse(error));
          server.listen(Number(callback.port), host, ready);
        }))).then(() => show(page.href), () => finish(new MuralError('Le port de retour est déjà utilisé sur cette machine.', { code: 'SIGN_IN' })));
      });
      await request({ grant_type: 'authorization_code', code, redirect_uri: redirectUri });
    },
  };
}
