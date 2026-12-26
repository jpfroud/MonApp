import { readFileSync } from 'node:fs';
import pg from 'pg';

/** Réglages de chaque session. Un plan générique évite de calculer d’avance les extractions JSON des déclencheurs. */
const settings = {
  client_min_messages: 'error', plan_cache_mode: 'force_generic_plan', jit: 'off', search_path: 'public', timezone: 'UTC',
  // Fixés ici, quoi que la base ou le compte prévoient : le contrôle du bail (pods.sql) lit après ses verrous, et connection.mjs double les apostrophes.
  standard_conforming_strings: 'on', default_transaction_isolation: 'read\\ committed',
  // Un pod disparu sans prévenir rend ainsi son verrou en 25 s environ, même si une réponse lui était en route ou une requête en cours.
  tcp_keepalives_idle: '10', tcp_keepalives_interval: '5', tcp_keepalives_count: '3', tcp_user_timeout: '25000', client_connection_check_interval: '5s',
};

/** « colonnes » : cette version nomme chaque colonne qu’elle lit. `migrate` refuse d’en ajouter une pendant que sert une version qui s’annonce « canevif ». */
const serviceName = 'canevif:colonnes';

export function clientOf(location, extra = {}, { connectionTimeoutMillis = 5000 } = {}) {
  const { user, database, host, port, passwordFile, ca, encrypted } = location;
  const options = Object.entries({ ...settings, ...extra }).map(([name, value]) => `-c ${name}=${value}`).join(' ');
  return new pg.Client({
    user, database, host, port, options, application_name: serviceName, connectionTimeoutMillis, keepAlive: true, keepAliveInitialDelayMillis: 10_000,
    // Relu à chaque connexion : un Secret renouvelé sert sans redémarrage.
    ...(passwordFile && { password: () => readFileSync(passwordFile, 'utf8').replace(/\r?\n$/u, '') }),
    ssl: encrypted ? { rejectUnauthorized: true, minVersion: 'TLSv1.2', ...(ca && { ca: readFileSync(ca, 'utf8') }) } : false,
  });
}
