/**
 * Une base neuve du vrai service pour un essai du produit, sans le pont de sqlite.mjs : c’est le seul mode où les postes (server/board-desks.mjs)
 * travaillent. tests/postgres/served.sh joue ainsi les essais qui ne parlent au serveur que par ses adresses.
 */
import { query, serviceBase } from './service/support.mjs';

export async function servedDatabase() {
  const undo = [];
  const template = process.env.CANEVIF_TEST_SERVED;
  const base = await serviceBase({ after: work => undo.unshift(work) }, { migrated: false });
  await query('postgres', `DROP DATABASE ${base.name}`);
  await query('postgres', `CREATE DATABASE ${base.name} OWNER service_proprietaire TEMPLATE ${template}`);
  return { path: base.address(), async close() { for (const work of undo) await work(); } };
}

// Lancé seul : prépare le modèle que chaque essai copie.
if (process.argv[1] === import.meta.filename) {
  const undo = [];
  const base = await serviceBase({ after: work => undo.unshift(work) });
  // Ce que lira et écrira cette version quand la suivante aura ajouté des colonnes pendant qu’elle sert.
  if (process.env.CANEVIF_TEST_COLUMNS) await query(base.name, `DO $$ DECLARE t text; BEGIN FOR t IN SELECT c.oid::regclass FROM pg_class c WHERE relnamespace = 'public'::regnamespace AND relkind = 'r' AND relname !~ '^cv_'
    LOOP EXECUTE format('ALTER TABLE %s ADD COLUMN essai_suivante text NOT NULL DEFAULT ''colonne de la version suivante''', t); END LOOP; END $$`);
  await query('postgres', `DROP DATABASE IF EXISTS ${process.argv[2]} WITH (FORCE)`);
  await query('postgres', `CREATE DATABASE ${process.argv[2]} OWNER service_proprietaire TEMPLATE ${base.name}`);
  for (const work of undo) await work();
}
