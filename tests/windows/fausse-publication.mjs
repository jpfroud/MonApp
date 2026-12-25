// Une fausse page de préversions, sur ce poste, pour les essais de -MettreAJour : liste, sommes et ZIP, servis comme GitHub, redirection comprise.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join, relative, sep } from 'node:path';
import { crc32 } from 'node:zlib';

const depot = '/jpfroud/MonApp';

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
  const place = { releases: [], files: {}, asked: [], elsewhere: '', history: [] };
  const server = createServer((request, response) => {
    const { pathname, searchParams } = new URL(request.url, 'http://localhost');
    place.asked.push(pathname);
    if (pathname === `/repos${depot}/releases`) return response.end(JSON.stringify(searchParams.get('page') === '1' ? place.releases : []));
    if (pathname.startsWith(`/repos${depot}/compare/`)) {
      const [from, to] = pathname.split('/').at(-1).split('...').map(version => place.history.indexOf(version));
      return from < 0 || to < 0 ? response.writeHead(404).end() : response.end(JSON.stringify({ status: to > from ? 'ahead' : to < from ? 'behind' : 'identical' }));
    }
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
    publish(version, date, folder, body = 'Préversion.\n\n<!-- canevif:controlee -->') {
      place.releases.push({ tag_name: `recette-canevif-${version}`, draft: false, prerelease: true, published_at: date, body });
      if (!folder) return;
      const name = `canevif-essai-${version}.zip`, data = zip(folder);
      place.files[`recette-canevif-${version}/${name}`] = data;
      place.files[`recette-canevif-${version}/SHA256-TELECHARGEMENTS.txt`] = `${createHash('sha256').update(data).digest('hex')}  ${name}\n`;
    },
    /** `history` : l’ordre des commits, du plus ancien au plus récent. */
    clear(history = ['aaaaaaa', 'bbbbbbb', 'ccccccc']) { Object.assign(place, { releases: [], files: {}, asked: [], elsewhere: '', history }); },
    close: () => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }),
  });
}
/** Le script commun, tel que le ZIP d’une version le porte. */
export const placeUpdater = (publication, repository, folder) =>
  writeFileSync(join(folder, 'mise-a-jour.ps1'), publication.script(readFileSync(join(repository, 'scripts/windows/mise-a-jour.ps1'), 'utf8')));

/** La ligne à coller d’un guide ou d’une page, version comprise. */
export const commandIn = text => /^& \{ .+ \}$/mu.exec(text)?.[0].replace(/\$v = '[0-9a-f]{7}'/u, "$v = '@COURT@'");
/** La même, tournée vers la fausse publication et vers un dossier de l’essai. */
export function towards(command, publication, version, place) {
  const curl = process.platform === 'win32' ? 'curl.exe' : 'curl', shell = process.env.POWERSHELL ?? 'pwsh';
  return command.replaceAll('@COURT@', version).replace('https://github.com', publication.base).replace('; powershell ', `; ${shell} `).replace('$HOME', `'${place}'`).replaceAll("'=https'", "'=http'").replaceAll('curl.exe', curl);
}
export function pastedCommand(repository, publication, version, place) {
  // Au gel, le guide et la page « suivante » remplacent les autres.
  const read = name => readFileSync([`${name}-suivante.md`, `${name}.md`].map(file => join(repository, 'docs/operations', file)).find(existsSync), 'utf8');
  const command = commandIn(read('guide-preversion'));
  if (!command || commandIn(read('page-preversion')) !== command) throw new Error('la page et le guide ne donnent pas la même commande');
  return towards(command, publication, version, place);
}
