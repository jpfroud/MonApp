// Total des parcours par navigateur et cause de chaque échec, d’après les journaux de browser-suite.sh.
import { readFileSync } from 'node:fs';

const results = process.env.results ?? '.local/logs/browser';
const totals = {};
for (const name of process.argv.slice(2)) {
  const total = totals[name.match(/\.(firefox|webkit)$/u)?.[1] ?? 'chromium'] ??= { files: 0, passed: 0, failed: 0, skipped: 0, incomplete: 0 };
  let log;
  try { log = readFileSync(`${results}/${name}.log`, 'utf8').replace(/\u001b\[[0-9;]*m/gu, ''); } catch { log = ''; }
  total.files++;
  const count = word => Number(log.match(new RegExp(`^ +(\\d+) ${word}`, 'mu'))?.[1] ?? 0);
  const failed = count('failed');
  total.passed += count('passed');
  total.failed += failed;
  total.skipped += count('skipped') + count('did not run');
  if (!failed && !log.includes('sortie 0')) { total.incomplete++; console.log(`${name} : interrompu — ${log.trim().split('\n').slice(-3).join(' | ').slice(0, 300)}`); }
  for (const block of log.split(/^ {2}\d+\) /mu).slice(1)) {
    const title = block.split('\n')[0].replace(/^.*?› /u, '').replace(/─+$/u, '').trim();
    const error = block.match(/^ {4}(?:\w*Error|Test timeout).*$/mu)?.[0].trim() ?? '';
    const target = block.match(/^ +(?:Locator:|- waiting for|Expected.*?:|Received.*?:).*$/gmu)?.slice(0, 3).map(line => line.trim()).join(' ; ') ?? '';
    const line = [...block.matchAll(/([\w.-]+\.mjs):(\d+):\d+/gu)].map(match => `${match[1].replace('.spec.mjs', '')}:${match[2]}`).slice(1, 4).join(' ');
    const source = block.match(/^ *> *\d+ \| *(.*)$/mu)?.[1] ?? '';
    console.log(`${name} › ${title.slice(0, 70)}\n    ${line} | ${error.slice(0, 160)} | ${target.slice(0, 260)}\n    > ${source.slice(0, 170)}`);
  }
}
for (const [browser, total] of Object.entries(totals)) console.log(`${browser} : ${Object.entries(total).map(([key, value]) => `${key} ${value}`).join(' · ')}`);
process.exitCode = Object.values(totals).some(total => total.failed || total.incomplete) ? 1 : 0;
