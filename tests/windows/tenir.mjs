// Un antivirus ou l’indexation tient un fichier à peine écrit : Windows refuse alors de renommer son dossier, ou de le remplacer.
import { spawn } from 'node:child_process';
import { rmSync, writeFileSync } from 'node:fs';

const windows = process.platform === 'win32';

/** Linux laisse renommer un dossier tenu : l’essai y imite le refus de Windows, tant que le fichier `flag` existe. Sous Windows, rien n’est changé au script. */
export function refusing(text, call, flag) {
  if (text.split(call).length !== 2) throw new Error(`introuvable, ou plusieurs fois : ${call}`);
  return windows ? text : text.replace(call, () => `if (Test-Path -LiteralPath '${flag}') { throw (New-Object System.IO.IOException 'Access to the path is denied (essai).', -2147024891) }; ${call}`);
}

const quoted = text => `'${text.replaceAll("'", "''")}'`;
/** Un PowerShell qui prend un fichier sans permettre de l’effacer ni de le remplacer : Node, lui, le permet toujours. */
async function holder(command, flag) {
  let child, closed = Promise.resolve();
  const place = { held: !windows, async release() { rmSync(flag, { force: true }); child?.kill(); await closed; } };
  if (!windows) { writeFileSync(flag, ''); return place; }
  child = spawn('powershell', ['-NoProfile', '-Command', `$f = $null; [Console]::Out.WriteLine('pret'); ${command}; [Console]::Out.WriteLine('tenu'); [Threading.Thread]::Sleep(600000)`], { env: Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^psmodulepath$/iu.test(name))) });
  closed = new Promise(resolve => child.on('close', resolve));
  let said = '';
  await new Promise((resolve, reject) => {
    child.stdout.on('data', data => { said += data; place.held = said.includes('tenu'); if (said.includes('pret')) resolve(); });
    child.once('close', () => reject(new Error('le programme qui tient le fichier s’est arrêté')));
  });
  return place;
}

/** Prend chaque fichier des dossiers de `parent` nommés comme `pattern`, dès qu’il paraît, comme un antivirus ; les garde jusqu’à release(), quatre minutes au plus. */
export const holdFolder = (parent, pattern, flag) => holder(`$pris = @{}; $fin = [DateTime]::UtcNow.AddMinutes(4); while ([DateTime]::UtcNow -lt $fin) { try { foreach ($d in [IO.Directory]::GetDirectories(${quoted(parent)})) { if ([IO.Path]::GetFileName($d) -cmatch ${quoted(pattern.source)}) { foreach ($n in [IO.Directory]::GetFiles($d, '*', 'AllDirectories')) { if (-not $pris[$n]) { try { $pris[$n] = [IO.File]::Open($n, 'Open', 'Read', 'Read'); if ($pris.Count -eq 1) { [Console]::Out.WriteLine('tenu') } } catch { $pris.Remove($n) } } } } } } catch { }; [Threading.Thread]::Sleep(1) }`, flag);

/** Tient un fichier qui existe déjà. */
export async function holdFile(file, flag) {
  const place = await holder(`$f = [IO.File]::Open(${quoted(file)}, 'Open', 'Read', 'Read')`, flag);
  while (!place.held) await new Promise(resolve => setTimeout(resolve, 20));
  return place;
}

/** Rend ce qui est tenu un instant après que le script a dit qu’il attend : il a donc bien été refusé. */
export function releaseOnce(hold, waiting) {
  let released;
  return text => { if (!released && waiting.test(text)) released = setTimeout(() => { void hold.release(); }, 1500); };
}
