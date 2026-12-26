import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

// A historical server can serve the current test UI to exercise its original visitor protocol.
const previousServer = process.env.CANEVIF_VISITOR_COLOR_PREVIOUS_SERVER;
const { createCanevifServer } = previousServer
  ? await import(pathToFileURL(previousServer).href)
  : await import('../../server/index.mjs');

export function makeVisitorApp(origin, dbPath, { v13Styles = false, generalAccessAccounts = false } = {}) {
  const settings = { CANEVIF_PUBLIC_ORIGIN: origin, CANEVIF_VISITOR_LINKS: '1', CANEVIF_VISITOR_CONTRIBUTION: '1', CANEVIF_VISITOR_HISTORY_V13_STYLES: v13Styles ? '1' : '0',
    CANEVIF_TRUSTED_PROXY_IPS: undefined, CANEVIF_OIDC_ISSUER: undefined, CANEVIF_OIDC_CLIENT_ID: undefined, CANEVIF_OIDC_CLIENT_SECRET: undefined };
  const before = Object.fromEntries(Object.keys(settings).map(name => [name, process.env[name]]));
  function apply(values) {
    for (const [name, value] of Object.entries(values)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
  try {
    apply(settings);
    return createCanevifServer({ dbPath, secureCookies: true, authRateLimit: false, generalAccessAccounts, ...(previousServer && { staticDir: resolve('dist') }) });
  } finally { apply(before); }
}
