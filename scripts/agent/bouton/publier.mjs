// Met en ligne ce que preparer.mjs a préparé. Lancé seulement par .github/workflows/publication-preversion.yml, quand le propriétaire appuie.
//   EMPREINTE=… node scripts/agent/bouton/publier.mjs <dossier>              brouillon, envoi, sommes relues, puis mise en ligne
//   node scripts/agent/bouton/publier.mjs <dossier> --nettoyer               après un échec : supprime le brouillon, jamais une page en ligne
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const folder = resolve(process.argv[2]), memory = `${folder}-brouillon`;
const base = `repos/${process.env.GITHUB_REPOSITORY}`;
const stop = message => { console.error(`::error::${message}`); process.exit(1); };
const gh = (args, options = {}) => execFileSync('gh', ['api', ...args], { encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['pipe', 'pipe', 'pipe'], ...options });
const api = (path, method = 'GET', body) => JSON.parse(gh([`${base}/${path}`, '--method', method, ...(body ? ['--input', '-'] : [])], body ? { input: JSON.stringify(body) } : {}) || 'null');
// Le refus de GitHub, et lui seul : une panne ne déplace pas l’étiquette.
const forbidden = error => /HTTP (?:403|422)/u.test(error.stderr);
const sha256 = content => createHash('sha256').update(content).digest('hex');

if (process.argv[3] === '--nettoyer') {
  if (!existsSync(memory)) { console.log('No draft to delete.'); process.exit(); }
  const id = readFileSync(memory, 'utf8');
  const { draft, html_url: url } = api(`releases/${id}`);
  if (draft) { api(`releases/${id}`, 'DELETE'); console.log('Draft deleted: nothing is online.'); }
  else console.log(`::warning::The page is online despite the error, with its files checked: ${url}`);
  process.exit();
}

const text = readFileSync(join(folder, 'publication.json'), 'utf8');
if (!process.env.EMPREINTE || sha256(text) !== process.env.EMPREINTE) stop('publication.json is not the one that was prepared.');
const { commit, tag, title, body, code, elsewhere, files, prepared } = JSON.parse(text);
for (const [name, sum] of Object.entries(files)) if (sha256(readFileSync(join(folder, name))) !== sum) stop(`${name} changed since it was prepared.`);

// « Re-run failed jobs » relance cette tâche seule : le relevé des failles et la date de l’accord seraient alors périmés.
const age = (process.env.VERSION_MAINTENANT ? Date.parse(process.env.VERSION_MAINTENANT) : Date.now()) - Date.parse(prepared);
if (!(age >= 0 && age < 2 * 3600 * 1000)) stop('Preparation too old: press the button again, without re-running this run.');

const refuseTaken = own => {
  if (api(`git/matching-refs/tags/${tag}`).some(({ ref }) => ref === `refs/tags/${tag}`)) stop(`The tag ${tag} already exists. Nothing was replaced.`);
  for (let page = 1, batch; page === 1 || batch.length === 100; page += 1) {
    batch = api(`releases?per_page=100&page=${page}`);
    if (batch.some(release => release.tag_name === tag && release.id !== own)) stop(`A page or a draft ${tag} already exists in "Releases". Nothing was replaced.`);
  }
};
refuseTaken();

// Sans target_commitish, l’étiquette ira sur la branche par défaut : GitHub refuse au jeton d’Actions tout commit dont les flux en diffèrent.
// Refusée malgré tout, l’étiquette sur ce commit cède à celle sur la branche par défaut, et la page le dit.
const draft = { tag_name: tag, name: title, body, draft: true, prerelease: false }, fallback = { target_commitish: process.env.GITHUB_SHA, body: body.replace(code, () => elsewhere) };
let release, onCommit = Boolean(commit);
if (onCommit) try { release = api('releases', 'POST', { ...draft, target_commitish: commit }); } catch (error) { if (!forbidden(error)) throw error; onCommit = false; }
release ??= api('releases', 'POST', commit ? { ...draft, ...fallback } : draft);
writeFileSync(memory, String(release.id));
if (!release.draft) stop('GitHub did not create a draft.');
const types = { zip: 'application/zip', md: 'text/markdown; charset=utf-8', json: 'application/json', txt: 'text/plain; charset=utf-8', ps1: 'text/plain; charset=utf-8' };
for (const name of Object.keys(files)) {
  gh([`${release.upload_url.replace(/\{.*$/u, '')}?name=${encodeURIComponent(name)}`, '--method', 'POST', '--header', `Content-Type: ${types[name.split('.').at(-1)]}`, '--input', join(folder, name)]);
}

const assets = api(`releases/${release.id}/assets?per_page=100`);
if (assets.map(asset => asset.name).sort().join() !== Object.keys(files).sort().join()) stop('Not every file is attached.');
for (const asset of assets) {
  const received = gh([`${base}/releases/assets/${asset.id}`, '--header', 'Accept: application/octet-stream'], { encoding: 'buffer' });
  if (sha256(received) !== files[asset.name]) stop(`${asset.name}: the file GitHub received is not the one that was sent.`);
}
refuseTaken(release.id);
const show = { draft: false, prerelease: false, make_latest: 'true' };
let online;
try { online = api(`releases/${release.id}`, 'PATCH', show); } catch (error) {
  if (!onCommit || !forbidden(error) || !api(`releases/${release.id}`).draft) throw error;
  online = api(`releases/${release.id}`, 'PATCH', { ...show, ...fallback });
}
if (online.draft || online.tag_name !== tag) stop('GitHub did not put the page online.');
const message = `Version online: [${title}](${online.html_url})`;
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## ${message}\n`);
console.log(message);
