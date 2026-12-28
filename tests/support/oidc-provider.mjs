import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';

const loopbacks = new Set(['127.0.0.1', 'localhost', '[::1]']);
const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
const challengeFor = (value) => createHash('sha256').update(value).digest('base64url');

export function createOidcTestProvider({
  issuer, clientId, clientSecret, redirectUri, subject = 'canevif-loopback-subject', metadataChanges = {}, loginScope = 'openid', identity,
}) {
  const issuerUrl = new URL(issuer);
  const callbackUrl = new URL(redirectUri);
  for (const url of [issuerUrl, callbackUrl]) {
    assert.equal(url.protocol, 'https:');
    assert.ok(loopbacks.has(url.hostname));
  }
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = { ...publicKey.export({ format: 'jwk' }), alg: 'RS256', use: 'sig', kid: 'loopback-fixture' };
  const codes = new Map();
  const calls = [];
  let sequence = 0;
  let delay;

  function authorize(authorizationUrl, subjectValue, { claims = {}, invalidSignature = false, omitIdToken = false } = {}) {
    const authorization = new URL(authorizationUrl);
    assert.equal(authorization.origin, issuerUrl.origin);
    assert.equal(authorization.pathname, new URL(`${issuer}/authorize`).pathname);
    const { searchParams: params } = authorization;
    assert.equal(params.get('client_id'), clientId);
    assert.equal(params.get('redirect_uri'), redirectUri);
    assert.equal(params.get('response_type'), 'code');
    assert.equal(params.get('response_mode'), 'query');
    assert.equal(params.get('code_challenge_method'), 'S256');
    const fresh = params.get('max_age') === '0';
    // Une association que l’espace réserve demande en plus l’adresse, pour que le fournisseur la certifie.
    assert.ok(fresh ? ['openid', 'openid email'].includes(params.get('scope')) : params.get('scope') === loginScope, params.get('scope'));
    if (fresh) assert.equal(params.get('prompt'), 'login');
    const code = `fixture-code-${++sequence}`;
    codes.set(code, {
      nonce: params.get('nonce'), challenge: params.get('code_challenge'), subject: subjectValue,
      invalidSignature, claims, omitIdToken, fresh,
    });
    return `${callbackUrl.pathname}?${new URLSearchParams({ code, state: params.get('state'), iss: issuer })}`;
  }

  async function fetchFixture(url, options) {
    const endpoint = new URL(url);
    assert.equal(endpoint.origin, issuerUrl.origin);
    assert.equal(options.redirect, 'error');
    calls.push(endpoint.pathname);
    if (endpoint.href === `${issuer}/.well-known/openid-configuration`) {
      return Response.json({
        issuer, authorization_endpoint: `${issuer}/authorize`, token_endpoint: `${issuer}/token`,
        jwks_uri: `${issuer}/jwks`, response_types_supported: ['code'], code_challenge_methods_supported: ['S256'],
        id_token_signing_alg_values_supported: ['RS256'], token_endpoint_auth_methods_supported: ['client_secret_basic'],
        authorization_response_iss_parameter_supported: true, ...metadataChanges,
      });
    }
    if (endpoint.href === `${issuer}/jwks`) return Response.json({ keys: [jwk] });
    if (endpoint.href !== `${issuer}/token` || options.method !== 'POST') throw new Error('Unexpected fixture request');
    const header = new Headers(options.headers).get('authorization');
    assert.match(header, /^Basic /);
    const credentials = Buffer.from(header.slice(6), 'base64').toString();
    assert.deepEqual(credentials.split(':').map((value) => decodeURIComponent(value.replaceAll('+', ' '))), [clientId, clientSecret]);
    const input = new URLSearchParams(options.body);
    const code = input.get('code');
    const record = codes.get(code);
    codes.delete(code);
    if (!record || !input.get('code_verifier') || record.challenge !== challengeFor(input.get('code_verifier'))
      || input.get('redirect_uri') !== redirectUri || input.get('grant_type') !== 'authorization_code') {
      return Response.json({ error: 'invalid_grant' }, { status: 400 });
    }
    if (delay) {
      const hold = delay;
      delay = null;
      hold.started();
      await hold.resume;
    }
    const now = Math.floor(Date.now() / 1000);
    const payload = `${encode({ alg: 'RS256', kid: jwk.kid })}.${encode({
      iss: issuer, sub: record.subject, aud: clientId, nonce: record.nonce, iat: now, exp: now + 120,
      ...(record.fresh ? { auth_time: now } : {}), ...record.claims,
    })}`;
    const signature = sign('sha256', Buffer.from(payload), privateKey);
    if (record.invalidSignature) signature[0] ^= 1;
    return Response.json({
      token_type: 'Bearer', access_token: 'fixture-access-token',
      ...(record.omitIdToken ? {} : { id_token: `${payload}.${signature.toString('base64url')}` }),
    });
  }

  return {
    calls, authorize, fetch: fetchFixture,
    holdNextExchange() {
      let started;
      let release;
      const entered = new Promise((resolve) => { started = resolve; });
      const resume = new Promise((resolve) => { release = resolve; });
      delay = { started, resume };
      return { entered, release };
    },
    async handleRequest(request, response) {
      try {
        const url = new URL(request.url, issuerUrl);
        if (request.method === 'GET' && url.pathname === new URL(`${issuer}/authorize`).pathname) {
          const selected = identity?.(url) ?? { subject };
          const callback = new URL(authorize(url, selected.subject, selected), callbackUrl.origin);
          response.writeHead(303, { Location: callback.href, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
          response.end();
          return;
        }
        let body = '';
        for await (const chunk of request) {
          body += chunk;
          if (body.length > 8192) throw new Error('Fixture request is too large');
        }
        const result = await fetchFixture(url.href, { method: request.method, headers: request.headers, body, redirect: 'error' });
        response.writeHead(result.status, {
          'Content-Type': result.headers.get('content-type') ?? 'application/json', 'Cache-Control': 'no-store',
        });
        response.end(Buffer.from(await result.arrayBuffer()));
      } catch {
        if (response.headersSent) response.destroy();
        else response.writeHead(400, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' }).end('Invalid local fixture request');
      }
    },
  };
}
