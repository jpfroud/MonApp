/**
 * Mis par register.mjs à la place de server/postgres/shared.mjs : une base d’essai n’a pas d’adresse, donc ses compteurs et ses connexions
 * commencées vivent dans un schéma à son nom. Les requêtes sont celles du service ; seule l’ouverture change.
 */
import { createHash, randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import pg from 'pg';
import { step } from '../../server/postgres/frozen.mjs';
import { SharedState as Served } from '../../server/postgres/shared.mjs';

const host = new URL(import.meta.url).search.slice(1);

class PathState extends Served {
  #schema;
  constructor(path) {
    super(path);
    this.#schema = `partage_${createHash('sha256').update(path === ':memory:' ? randomUUID() : resolve(String(path))).digest('hex').slice(0, 24)}`;
  }
  _connect() { return new pg.Client({ host, user: 'canevif', database: 'postgres', options: `-c search_path=${this.#schema} -c client_min_messages=error` }); }
  async _prepare(client) {
    if ((await client.query('SELECT 1 FROM pg_namespace WHERE nspname = $1', [this.#schema])).rowCount) return;
    // Deux processus d’un même essai peuvent arriver ensemble.
    await client.query(`BEGIN; SELECT pg_advisory_xact_lock(hashtext('${this.#schema}'))`);
    if (!(await client.query('SELECT 1 FROM pg_namespace WHERE nspname = $1', [this.#schema])).rowCount) {
      await client.query(`CREATE SCHEMA ${this.#schema}`);
      await client.query(step('0003-secrets-et-limites').sql);
    }
    await client.query('COMMIT');
  }
}
export function SharedState(address) { return /^postgres(?:ql)?:/iu.test(address) ? new Served(address) : new PathState(address); }
