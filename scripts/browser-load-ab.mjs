import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { browserBuildFingerprint } from './browser-trace.mjs';

const { values } = parseArgs({ options: {
  seconds: { type: 'string', default: '30' },
  reverse: { type: 'boolean', default: false },
  dist: { type: 'string', default: 'dist' },
} });
const seconds = Number(values.seconds);
if (!Number.isInteger(seconds) || seconds < 5 || seconds > 120) throw new Error('seconds doit être compris entre 5 et 120.');

const workspace = fileURLToPath(new URL('../', import.meta.url));
const bench = fileURLToPath(new URL('./browser-load.mjs', import.meta.url));
const artifactDir = resolve(process.cwd(), values.dist);
const localDir = join(workspace, '.local');
const build = await browserBuildFingerprint(artifactDir);
await mkdir(localDir, { recursive: true });
const output = await mkdtemp(join(localDir, 'comparaison-navigateurs-'));
const arms = [1, 12];
if (values.reverse) arms.reverse();
const results = [];

for (const browsers of arms) {
  const path = join(output, `chromium-${browsers}.json`);
  const child = spawn(process.execPath, [bench, '--clients', '120', '--objects', '5000', '--seconds', String(seconds),
    '--browsers', String(browsers), '--diagnostics', '--dist', artifactDir, '--output', path], { cwd: workspace, stdio: 'inherit' });
  const [exitCode, signal] = await once(child, 'close');
  const report = await readFile(path, 'utf8').then(JSON.parse, () => null);
  const result = { browsers, exitCode, signal, report: report ? path : null };
  if (report) {
    result.buildVerified = report.build.unchanged && report.build.sha256 === build.sha256;
    result.activeEditors = report.activity.activeEditors;
    result.renderer = report.renderer;
    result.acknowledged = report.activity.acknowledged;
    result.converged = report.integrity.converged && report.integrity.uiConverged;
    result.canvasIntervals = report.measurements.canvasIntervals;
    result.worstBrowserCanvasP95Ms = Math.max(...report.browsers.map((peer) => peer.canvasIntervals.p95Ms ?? Infinity));
    result.inputToDraw = report.measurements.inputToDraw;
    result.remoteToDraw = report.measurements.remoteToDraw;
    result.sceneCallback = report.measurements.diagnostics.sceneCallback;
    result.thresholds = report.thresholds;
  }
  results.push(result);
  const current = await browserBuildFingerprint(artifactDir);
  if (current.sha256 !== build.sha256) break;
}

const summary = {
  build, clients: 120, objects: 5000, seconds, executionOrder: arms,
  caveat: 'Les deux scénarios utilisent le même poste et le même build, dans deux exécutions successives. La comparaison ne représente pas une recette distribuée.',
  results,
};
const reportPath = join(output, 'comparaison.json');
await writeFile(reportPath, JSON.stringify(summary, null, 2) + '\n');
console.log(`Comparaison disponible dans ${reportPath}`);
if (results.length !== 2 || results.some((result) => result.exitCode !== 0 || !result.buildVerified)) process.exitCode = 1;
