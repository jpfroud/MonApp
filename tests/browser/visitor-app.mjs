import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

// A historical server can serve the current test UI to exercise its original visitor protocol.
const previousServer = process.env.MONAPP_VISITOR_COLOR_PREVIOUS_SERVER;
const { createMonAppServer } = previousServer
  ? await import(pathToFileURL(previousServer).href)
  : await import('../../server/index.mjs');

export function makeVisitorApp(origin, dbPath, { v13Styles = false, generalAccessAccounts = false } = {}) {
  const settings = { MONAPP_PUBLIC_ORIGIN: origin, MONAPP_VISITOR_LINKS: '1', MONAPP_VISITOR_CONTRIBUTION: '1', MONAPP_VISITOR_HISTORY_V13_STYLES: v13Styles ? '1' : '0',
    MONAPP_TRUSTED_PROXY_IPS: undefined, MONAPP_OIDC_ISSUER: undefined, MONAPP_OIDC_CLIENT_ID: undefined, MONAPP_OIDC_CLIENT_SECRET: undefined };
  const before = Object.fromEntries(Object.keys(settings).map(name => [name, process.env[name]]));
  function apply(values) {
    for (const [name, value] of Object.entries(values)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
  try {
    apply(settings);
    return createMonAppServer({ dbPath, secureCookies: true, authRateLimit: false, generalAccessAccounts, ...(previousServer && { staticDir: resolve('dist') }) });
  } finally { apply(before); }
}
