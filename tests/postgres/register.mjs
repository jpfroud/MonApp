/**
 * À charger par NODE_OPTIONS=--import : les essais, le serveur, ses fils et ses processus enfants reçoivent
 * la base PostgreSQL d’essai là où ils demandent node:sqlite, et le serveur accepte un chemin de fichier à la place d’une adresse. Sert aux essais seulement (lot 44, tranche 2).
 */
import processes from 'node:child_process';
import { registerHooks, syncBuiltinESMExports } from 'node:module';
import { promisify } from 'node:util';
import threads from 'node:worker_threads';

// Le dossier voyage dans l’adresse du module : certains fils du serveur démarrent sans aucune variable d’environnement.
const { search } = new URL(import.meta.url);
if (!search) throw new Error('Adresse attendue : register.mjs?dossier-du-postgresql-d-essai');
const own = name => new URL(`./${name}.mjs${search}`, import.meta.url).href;
const product = name => new URL(`../../server/${name}.mjs`, import.meta.url).href;
/** Module demandé, depuis tel module du produit seulement. */
const replaced = new Map([
  [`${product('postgres/connection')} ${product('database')}`, own('served-path')],
  [`${product('postgres/location')} ${product('database')}`, own('served-path')],
  [`${product('board-desks')} ${product('index')}`, own('served-desks')],
  [`${product('postgres/shared')} ${product('database')}`, own('served-shared')],
]);
// Playwright donne déjà l’adresse complète, Node le chemin écrit dans le module.
const target = (specifier, from) => (from && /^(?:\.|file:)/u.test(specifier) ? new URL(specifier, from).href : specifier);
registerHooks({
  resolve(specifier, context, next) {
    const url = specifier === 'node:sqlite' ? own('sqlite') : replaced.get(`${target(specifier, context.parentURL)} ${context.parentURL}`);
    return url ? { url, shortCircuit: true } : next(specifier, context);
  },
});
// Un fil créé avec « env: {} » et « execArgv: [] » ne lirait pas NODE_OPTIONS : il reçoit ce module par son adresse.
threads.Worker = class extends threads.Worker {
  constructor(file, options = {}) { super(file, options.env ? { ...options, execArgv: [`--import=${import.meta.url}`, ...options.execArgv ?? []] } : options); }
};
// De même pour un processus lancé avec un environnement réduit.
const reached = original => function (...args) {
  const at = args.findLastIndex(item => item && typeof item === 'object' && !Array.isArray(item));
  if (args[at]?.env && !args[at].env.NODE_OPTIONS && process.env.NODE_OPTIONS) args[at] = { ...args[at], env: { ...args[at].env, NODE_OPTIONS: process.env.NODE_OPTIONS } };
  return original.apply(this, args);
};
for (const launch of ['spawn', 'fork', 'execFile', 'spawnSync', 'execFileSync']) {
  const original = processes[launch];
  processes[launch] = reached(original);
  if (original[promisify.custom]) processes[launch][promisify.custom] = reached(original[promisify.custom]);
}
syncBuiltinESMExports();
