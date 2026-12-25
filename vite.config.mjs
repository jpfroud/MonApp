import { readFileSync, readdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, extname, join, resolve } from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const pdfVersion = '6.5.438';
const pdfAssetTypes = new Map([
  ['.js', 'text/javascript; charset=utf-8'], ['.ttf', 'font/ttf'], ['.icc', 'application/vnd.iccprofile'],
]);

function pdfImportResources() {
  const require = createRequire(import.meta.url);
  const packagePath = require.resolve('pdfjs-dist/package.json');
  const root = dirname(packagePath);
  const { version } = JSON.parse(readFileSync(packagePath, 'utf8'));
  if (version !== pdfVersion) throw new Error(`Version des ressources PDF.js inattendue (${version}).`);

  function files(folder, pattern) {
    const names = readdirSync(join(root, folder), { withFileTypes: true })
      .filter(entry => entry.isFile() && pattern.test(entry.name))
      .map(entry => `${folder}/${entry.name}`).sort();
    if (!names.length) throw new Error(`Ressources PDF.js manquantes (${folder}).`);
    return names;
  }

  const names = [
    'LICENSE', 'cmaps/LICENSE', ...files('cmaps', /^[\w.-]+\.bcmap$/u),
    'standard_fonts/LICENSE_FOXIT', 'standard_fonts/LICENSE_LIBERATION', ...files('standard_fonts', /^[\w.-]+\.(pfb|ttf)$/u),
    'iccs/LICENSE', ...files('iccs', /^[\w.-]+\.icc$/u),
    'wasm/jbig2_nowasm_fallback.js', 'wasm/LICENSE_JBIG2', 'wasm/LICENSE_PDFJS_JBIG2',
    'wasm/openjpeg_nowasm_fallback.js', 'wasm/LICENSE_OPENJPEG', 'wasm/LICENSE_PDFJS_OPENJPEG',
  ];
  const resources = new Map(names.map(name => [`/assets/pdfjs-${pdfVersion}/${name}`, join(root, name)]));

  return {
    name: 'canevif-pdf-import-resources',
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        if (request.method !== 'GET' && request.method !== 'HEAD') return next();
        const path = resources.get(request.url?.split('?', 1)[0]);
        if (!path) return next();
        void readFile(path).then(bytes => {
          response.writeHead(200, {
            'Content-Type': pdfAssetTypes.get(extname(path)) ?? 'application/octet-stream',
            'Content-Length': bytes.byteLength,
            'Cache-Control': 'no-cache',
            'X-Content-Type-Options': 'nosniff',
          });
          response.end(request.method === 'HEAD' ? undefined : bytes);
        }).catch(next);
      });
    },
    generateBundle() {
      for (const [url, path] of resources) {
        this.emitFile({ type: 'asset', fileName: url.slice(1), source: readFileSync(path) });
      }
    },
  };
}

export default defineConfig({
  input: {
    index: resolve(import.meta.dirname, 'index.html'),
    embed: resolve(import.meta.dirname, 'embed.html'),
  },
  plugins: [react(), pdfImportResources()],
  build: { license: { fileName: 'third-party-licenses.txt' } },
  server: { host: '127.0.0.1', strictPort: true },
});
