/**
 * Ce que tous les pods comptent ou gardent ensemble quelques minutes : essais, crédits, connexions d’entreprise commencées (étape 0003).
 *
 * Des connexions à part, asynchrones, qui ne prennent jamais le verrou unique du stockage : un essai de mot de passe n’attend aucun tableau, et aucun
 * tableau ne l’attend. Les deux tables ne passent pas par le journal de PostgreSQL : rien ne s’écrit sur disque avant de répondre, et un arrêt
 * brutal de la base les vide — chacun recommence sa connexion.
 */
import pg from 'pg';
import { databaseLinkLost } from './codes.mjs';
import { postgresLocation } from './location.mjs';
import { clientOf } from './session.mjs';

/** Une ligne occupée ou une base muette fait refuser la demande, jamais attendre toute une page. `silence` : sans aucune réponse, la connexion se ferme. */
const silence = 6000;
const limits = { statement_timeout: '5s', lock_timeout: '3s', idle_in_transaction_session_timeout: '10s' };
const lost = error => Object.assign(new Error(`Liaison avec PostgreSQL perdue : ${error.code ?? error.message}`, { cause: error }), { code: databaseLinkLost });

/**
 * $2 : part voulue ; $3 : le moins utile ; $4 : plafond ; $5 : fenêtre en millisecondes. L’heure est celle de la base, la même pour tous les pods.
 * La ligne reste verrouillée du calcul à l’écriture : deux pods ne reçoivent jamais ensemble plus que le plafond.
 */
const taking = `INSERT INTO cv_limits AS l (key, used, granted, until)
  VALUES ($1, least($2::bigint, $4::bigint), least($2::bigint, $4::bigint), now() + $5::bigint * interval '1 millisecond')
  ON CONFLICT (key) DO UPDATE SET (used, granted, until) = (
    SELECT base + share, share, until FROM (
      SELECT base, CASE WHEN base + $2::bigint <= $4::bigint THEN $2::bigint WHEN base + $3::bigint <= $4::bigint THEN $4::bigint - base ELSE 0 END AS share, until FROM (
        SELECT CASE WHEN l.until <= now() THEN 0 ELSE l.used END AS base, CASE WHEN l.until <= now() THEN excluded.until ELSE l.until END AS until) AS window_) AS shared)
  RETURNING used::float8 AS used, granted::float8 AS granted, extract(epoch FROM until - now())::float8 * 1000 AS remaining`;
const charging = `INSERT INTO cv_limits AS l (key, used, granted, until) VALUES ($1, $2::bigint, 0, now() + $3::bigint * interval '1 millisecond')
  ON CONFLICT (key) DO UPDATE SET used = CASE WHEN l.until <= now() THEN 0 ELSE l.used END + excluded.used, granted = 0,
    until = CASE WHEN l.until <= now() THEN excluded.until ELSE l.until END
  RETURNING used::float8 AS used, extract(epoch FROM until - now())::float8 * 1000 AS remaining`;

/** Une connexion ne porte qu’une demande à la fois : quatre au plus suffisent à la foule du matin, et une seule reste ouverte au calme. */
const connections = { min: 1, max: 4, idleTimeoutMillis: 30_000, connectionTimeoutMillis: 5000 };

export class SharedState {
  #address; #pool; #closed = false;
  constructor(address) { this.#address = address; }

  /** Remplacé par les essais, dont les bases n’ont pas d’adresse. */
  _connect() { return clientOf(postgresLocation(this.#address), limits); }
  async _prepare() {}

  #open() {
    if (this.#pool) return this.#pool;
    const connect = () => this._connect();
    // `new Client()` rend l’objet que la fonction renvoie : la même liaison chiffrée et vérifiée que le stockage.
    this.#pool = new pg.Pool({ ...connections, Client: function Client() { return connect(); }, onConnect: client => this._prepare(client) });
    this.#pool.on('error', () => {}); // Coupée au repos : elle sort du groupe, et la demande suivante en ouvre une autre.
    return this.#pool;
  }
  async #query(name, text, values) {
    if (this.#closed) throw lost(new Error('service arrêté'));
    let client;
    try { client = await this.#open().connect(); } catch (error) { throw lost(error); }
    const dropped = () => {}; // Une coupure pendant la demande la fait échouer ; l’événement n’a rien à ajouter.
    client.on('error', dropped);
    let failed;
    try { return await client.query({ name: `cv_${name}`, text, values, query_timeout: silence }); } catch (error) {
      // Une réponse de PostgreSQL porte sa gravité ; sans elle, ou à l’arrêt du serveur, la connexion est finie.
      if (error.severity && !/^(?:08|57P)/u.test(error.code)) throw error;
      failed = lost(error);
      throw failed;
    } finally {
      client.off('error', dropped);
      client.release(failed);
      if (failed) client.connection.stream.destroy(); // Un adieu poli attendrait une réponse qui ne vient plus.
    }
  }

  async take(key, { want, least, most, window }) {
    const { rows: [row] } = await this.#query('take', taking, [key, want, least, most, window]);
    return row;
  }
  /** Compte ce qui est déjà fait, même au-delà du plafond. */
  async charge(key, { count, window }) {
    const { rows: [row] } = await this.#query('charge', charging, [key, count, window]);
    return row;
  }

  // Connexions d’entreprise commencées : oidc-flows.mjs. `turn` change à chaque étape, et chaque étape exige celui qu’elle a lu.
  async putFlow({ key, turn, sessionHash, sealed, expiresAt }, now, most) {
    const { rowCount } = await this.#query('flow_put', `INSERT INTO cv_oidc_flows (key, turn, session_hash, sealed, expires_at)
      SELECT $1, $2, $3, $4, $5::bigint WHERE (SELECT count(*) FROM cv_oidc_flows WHERE expires_at > $6::bigint AND sealed <> ''::bytea) < $7::bigint`, [key, turn, sessionHash, sealed, expiresAt, now, most]);
    return rowCount === 1;
  }
  /** Une connexion que gardait le navigateur revient : la première demande la prend, sur un seul pod. Une ligne vide la marque comme déjà servie. */
  async claimStart({ key, turn, expiresAt }) {
    const { rowCount } = await this.#query('start_claim', `INSERT INTO cv_oidc_flows (key, turn, claimed, sealed, expires_at)
      VALUES ($1, $2, true, ''::bytea, $3::bigint) ON CONFLICT (key) DO NOTHING`, [key, turn, expiresAt]);
    return rowCount === 1;
  }
  /** Abandonnée, à n’importe quelle étape : elle ne servira plus. */
  async spendStart({ key, turn, expiresAt }) {
    await this.#query('start_spend', `INSERT INTO cv_oidc_flows (key, turn, claimed, sealed, expires_at) VALUES ($1, $2, true, ''::bytea, $3::bigint)
      ON CONFLICT (key) DO UPDATE SET turn = excluded.turn, claimed = true, sealed = excluded.sealed`, [key, turn, expiresAt]);
  }
  async readFlow(key, now) {
    const { rows: [row] } = await this.#query('flow_read', `SELECT turn, claimed, attempts, sealed, expires_at::float8 AS "expiresAt" FROM cv_oidc_flows
      WHERE key = $1 AND expires_at > $2::bigint`, [key, now]);
    return row;
  }
  /** Une seule demande, sur un seul pod, obtient la suite. */
  async claimFlow(key, turn, now) {
    const { rowCount } = await this.#query('flow_claim', 'UPDATE cv_oidc_flows SET claimed = true WHERE key = $1 AND turn = $2 AND NOT claimed AND expires_at > $3::bigint', [key, turn, now]);
    return rowCount === 1;
  }
  async replaceFlow(key, turn, { turn: next, attempts, sealed }, now) {
    const { rowCount } = await this.#query('flow_replace', `UPDATE cv_oidc_flows SET turn = $3, claimed = false, attempts = $4, sealed = $5
      WHERE key = $1 AND turn = $2 AND expires_at > $6::bigint`, [key, turn, next, attempts, sealed, now]);
    return rowCount === 1;
  }
  /** Sans `turn`, à n’importe quelle étape. */
  async removeFlow(key, turn = null) {
    const { rowCount } = await this.#query('flow_remove', 'DELETE FROM cv_oidc_flows WHERE key = $1 AND ($2::text IS NULL OR turn = $2)', [key, turn]);
    return rowCount === 1;
  }
  async endFlows(sessionHashes) { await this.#query('flow_end', 'DELETE FROM cv_oidc_flows WHERE session_hash = ANY($1::text[])', [sessionHashes]); }

  async sweepLimits() { await this.#query('sweep', 'DELETE FROM cv_limits WHERE until <= now()', []); }
  async sweepFlows(now) { await this.#query('flow_sweep', 'DELETE FROM cv_oidc_flows WHERE expires_at <= $1::bigint', [now]); }

  async close() {
    this.#closed = true;
    await this.#pool?.end().catch(() => {});
  }
}
