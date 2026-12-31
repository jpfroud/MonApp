// Un antivirus ou l’indexation tient un fichier à peine écrit : Windows refuse alors de renommer son dossier, ou de le remplacer.
import { spawn } from 'node:child_process';
import { closeSync, openSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const windows = process.platform === 'win32';

/** Linux laisse renommer un dossier tenu : l’essai y imite le refus de Windows, tant que le fichier `flag` existe. Sous Windows, rien n’est changé au script. */
export function refusing(text, call, flag) {
  if (text.split(call).length !== 2) throw new Error(`introuvable, ou plusieurs fois : ${call}`);
  return windows ? text : text.replace(call, () => `if (Test-Path -LiteralPath '${flag}') { throw (New-Object System.IO.IOException 'Access to the path is denied (essai).', -2147024891) }; ${call}`);
}

/** Ouvre un fichier du premier dossier de `parent` nommé comme `pattern`, dès qu’il paraît, et le garde ouvert jusqu’à release(). */
export function holdFolder(parent, pattern, flag, { seconds } = {}) {
  let handle, timer;
  const place = { held: false, release() { clearInterval(timer); if (handle !== undefined) closeSync(handle); handle = undefined; rmSync(flag, { force: true }); } };
  const taken = () => { place.held = true; clearInterval(timer); if (seconds) setTimeout(place.release, seconds * 1000).unref(); };
  if (!windows) writeFileSync(flag, '');
  timer = setInterval(() => {
    try {
      const folder = readdirSync(parent).find(name => pattern.test(name));
      const file = folder && readdirSync(join(parent, folder), { withFileTypes: true }).find(entry => entry.isFile());
      if (!file) return;
      handle = openSync(join(parent, folder, file.name), 'r');
      taken();
    } catch { /* Pas encore là, ou en cours d’écriture. */ }
  }, 1);
  return place;
}

/** Tient un fichier sans permettre de le remplacer. Node ouvre toujours en le permettant : c’est PowerShell qui tient. */
export async function holdFile(file, flag) {
  if (!windows) { writeFileSync(flag, ''); return { release: async () => rmSync(flag, { force: true }) }; }
  const child = spawn('powershell', ['-NoProfile', '-Command', `$f = [IO.File]::Open('${file.replaceAll("'", "''")}', 'Open', 'Read', 'Read'); [Console]::Out.WriteLine('tenu'); [void][Console]::In.ReadLine(); $f.Dispose()`]);
  const closed = new Promise(resolve => child.on('close', resolve));
  await new Promise((resolve, reject) => { child.stdout.once('data', resolve); child.once('close', () => reject(new Error('fichier non tenu'))); });
  return { release: async () => { child.stdin.end('\n'); await closed; } };
}
