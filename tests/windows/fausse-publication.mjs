// Une fausse page de versions, sur ce poste, pour les essais de -MettreAJour : liste, sommes et ZIP, servis comme GitHub, redirection comprise.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join, relative, sep } from 'node:path';
import { crc32 } from 'node:zlib';

/** Le dépôt, et le nom que demandent encore les versions 1.0.0 à 1.0.2 déjà installées. */
const depot = '/jpfroud/canevif', former = '/jpfroud/MonApp';
export const [formerDepot, currentDepot] = [former, depot].map(path => path.slice(1));

/** Un ZIP sans compression : aucun outil n’est commun à Linux et à Windows. */
function zip(folder) {
  const parts = [], index = [];
  let at = 0;
  const files = readdirSync(folder, { recursive: true, withFileTypes: true }).filter(entry => entry.isFile()).map(entry => join(entry.parentPath, entry.name));
  for (const path of files) {
    const name = Buffer.from(relative(folder, path).split(sep).join('/')), data = readFileSync(path);
    const common = Buffer.alloc(26);
    [20, 0x800, 0, 0, 0x5c21].forEach((value, rank) => common.writeUInt16LE(value, rank * 2));
    common.writeUInt32LE(crc32(data), 10);
    common.writeUInt32LE(data.length, 14);
    common.writeUInt32LE(data.length, 18);
    common.writeUInt16LE(name.length, 22);
    const tail = Buffer.alloc(14);
    tail.writeUInt32LE(at, 10);
    parts.push(Buffer.from('PK\x03\x04'), common, name, data);
    index.push(Buffer.from('PK\x01\x02\x14\x00'), common, tail, name);
    at += 30 + name.length + data.length;
  }
  const directory = Buffer.concat(index), end = Buffer.alloc(18);
  end.writeUInt16LE(files.length, 4);
  end.writeUInt16LE(files.length, 6);
  end.writeUInt32LE(directory.length, 8);
  end.writeUInt32LE(at, 12);
  return Buffer.concat([...parts, directory, Buffer.from('PK\x05\x06'), end]);
}

export async function fakePublication() {
  const place = { releases: [], files: {}, asked: [], elsewhere: '', movedTo: '' };
  const server = createServer((request, response) => {
    const { pathname, search, searchParams } = new URL(request.url, 'http://localhost');
    place.asked.push(pathname);
    // Relevé sur GitHub après le renommage : les pages mènent au nouveau nom, l’API au numéro du dépôt.
    if ([`${former}/`, `/repos${former}/`].some(start => pathname.startsWith(start))) {
      const target = pathname.startsWith('/repos/') ? pathname.replace(`/repos${former}`, '/repositories/42') : pathname.replace(former, depot);
      return response.writeHead(301, { Location: `${place.movedTo || base}${target}${search}` }).end();
    }
    if ([`/repos${depot}/releases`, '/repositories/42/releases'].includes(pathname)) return response.end(JSON.stringify(searchParams.get('page') === '1' ? place.releases : []));
    // Comme GitHub : la version marquée « dernière », jamais une préversion.
    if (pathname === `${depot}/releases/latest/download/installer.ps1` && place.latest) return response.writeHead(302, { Location: `${depot}/releases/download/v${place.latest}/installer.ps1` }).end();
    if (pathname.startsWith(`${depot}/releases/download/`) && place.files[pathname.split('/').slice(-2).join('/')]) {
      return response.writeHead(302, { Location: place.elsewhere || `/fichiers/${pathname.split('/').slice(-2).join('/')}` }).end();
    }
    const file = pathname.startsWith('/fichiers/') && place.files[pathname.slice('/fichiers/'.length)];
    return file ? response.end(file) : response.writeHead(404).end();
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address(), base = `http://127.0.0.1:${port}`;
  return Object.assign(place, {
    base,
    /** Le dépôt et les hôtes sont écrits en dur : l’essai les change dans sa propre copie du script. */
    script(source) {
      let text = source;
      for (const [from, to] of [["$hoteApi = 'https://api.github.com'", `$hoteApi = '${base}'`], ["$hoteSite = 'https://github.com'", `$hoteSite = '${base}'`],
        [String.raw`$hotesPermis = '^https://(api\.github\.com|github\.com|[a-z0-9-]+\.githubusercontent\.com)/'`, `$hotesPermis = '^http://127\\.0\\.0\\.1:${port}/'`]]) {
        if (text.split(from).length !== 2) throw new Error(`introuvable : ${from}`);
        text = text.replace(from, () => to);
      }
      return text;
    },
    /** Seule une version numérotée, contrôlée et rangée hors des préversions peut être prise. `installer` : le dossier où la commande à coller doit poser Canevif. */
    publish(version, date, folder, { body = 'Version.\n\n<!-- canevif:controlee -->', prerelease = false, installer, repository } = {}) {
      place.releases.push({ tag_name: `v${version}`, draft: false, prerelease, published_at: date, body });
      if (!folder) return;
      const name = `canevif-${version}.zip`, data = zip(folder);
      place.files[`v${version}/${name}`] = data;
      place.files[`v${version}/SHA256SUMS.txt`] = `${createHash('sha256').update(data).digest('hex')}  ${name}\n`;
      if (!installer) return;
      place.latest = version;
      place.files[`v${version}/installer.ps1`] = towards(readFileSync(join(repository, 'scripts/windows/installer.ps1'), 'utf8').replaceAll('@NUMERO@', version), base, installer);
    },
    clear() { Object.assign(place, { releases: [], files: {}, asked: [], elsewhere: '', latest: '', movedTo: '' }); },
    close: () => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }),
  });
}
/** Le script commun, tel que le ZIP d’une version le porte. */
export const placeUpdater = (publication, repository, folder) =>
  writeFileSync(join(folder, 'mise-a-jour.ps1'), publication.script(readFileSync(join(repository, 'scripts/windows/mise-a-jour.ps1'), 'utf8')));

/** La ligne à coller d’un document : elle lit installer.ps1, qui fait le reste. */
export const commandIn = text => /^irm https:\/\/github\.com\/jpfroud\/canevif\/releases\/latest\/download\/installer\.ps1 \| iex$/mu.exec(text)?.[0];
/** installer.ps1, tourné vers la fausse publication et vers un dossier de l’essai. */
export function towards(source, base, place) {
  let text = source;
  // Une adresse, un dossier : introuvables, l’essai irait sur le vrai GitHub ou dans le vrai dossier de la personne.
  for (const [from, to] of [['$source = "https://github.com', `$source = "${base}`], ['Join-Path $HOME ', `Join-Path '${place}' `]]) {
    if (text.split(from).length !== 2) throw new Error(`introuvable : ${from}`);
    text = text.replace(from, () => to);
  }
  return text.replaceAll("'=https'", "'=http'").replaceAll('curl.exe', process.platform === 'win32' ? 'curl.exe' : 'curl');
}
/** La même commande partout où une personne peut la lire. */
export function pastedCommand(repository, publication) {
  const commands = new Set(['README.md', 'README.fr.md', 'docs/operations/installation.md', 'docs/operations/installation.fr.md', 'docs/operations/publication/page.md'].map(file => commandIn(readFileSync(join(repository, file), 'utf8'))));
  const [command] = commands;
  if (commands.size !== 1 || !command) throw new Error('les documents ne donnent pas tous la même commande à coller');
  return command.replace('https://github.com', publication.base);
}
