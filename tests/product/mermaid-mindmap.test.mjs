import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { normalizeMindMapArchive } from '../../server/mind-map.mjs';
import { boardObjectInput } from '../../server/validation.mjs';
import { copyObjects } from '../../src/clipboard.ts';
import { deriveMindMapBranches, projectMindMapView } from '../../src/mind-map.ts';

const layout = new URL('../../src/mermaid-layout.ts', import.meta.url).href;
const hook = registerHooks({
  resolve(specifier, context, nextResolve) {
    return nextResolve(specifier === './shape-geometry' && context.parentURL === layout ? specifier + '.ts' : specifier, context);
  },
});
const { parseMermaidMindmap } = await import('../../src/mermaid-mindmap.ts');
const { prepareMermaidScene } = await import('../../src/mermaid-scene.ts');
hook.deregister();

const source = [
  '\uFEFF%% Plan de séance',
  'mindmap',
  '  root((Atelier 💡))',
  '     Décisions & risques',
  '         vote["Critères [publics]"]',
  '       Échéance',
  '',
  '        %% Une note sur les branches',
  '     Pratique',
  '       métier(Échéance)',
].join('\r\n');

test('mindmap parses Unicode names and keeps Mermaid’s nearest less-indented ancestor', () => {
  const { nodes } = parseMermaidMindmap(source);
  assert.deepEqual(nodes.map(({ label, parent, depth, shape }) => [label, parent, depth, shape]), [
    ['Atelier 💡', null, 0, 'ellipse'],
    ['Décisions & risques', 0, 1, 'rounded'],
    ['Critères [publics]', 1, 2, 'rect'],
    ['Échéance', 1, 2, 'rounded'],
    ['Pratique', 0, 1, 'rounded'],
    ['Échéance', 4, 2, 'rounded'],
  ]);
});

test('the Mermaid dispatcher produces editable mind-map nodes in parent-first order without stored edges', () => {
  const result = prepareMermaidScene(source);
  assert.equal(result.summary, '6 nœuds, 5 branches');
  const scene = result.objects.map(boardObjectInput);
  const [root, first, vote, date, second, siblingDate] = scene;
  assert.equal(new Set(scene.map(node => node.id)).size, scene.length);
  assert.deepEqual(scene.map(node => node.type), Array(6).fill('rect'));
  assert.deepEqual(scene.map(node => node.mindMapParentId), [null, root.id, first.id, first.id, root.id, second.id]);
  assert.equal(root.shape, 'ellipse');
  assert.equal(vote.shape, 'rectangle');
  assert.deepEqual(normalizeMindMapArchive(scene, { parentsFirst: true }), scene);
  assert.deepEqual(deriveMindMapBranches(scene).map(({ fromId, toId }) => [fromId, toId]), [
    [root.id, first.id], [first.id, vote.id], [first.id, date.id], [root.id, second.id], [second.id, siblingDate.id],
  ]);
  assert.deepEqual(projectMindMapView(scene, new Set([first.id])).objects.map(node => node.id), [root.id, first.id, second.id, siblingDate.id]);
  assert.ok(root.x + root.w < first.x && first.x + first.w < vote.x);
  assert.equal(first.x, second.x);
  assert.equal(vote.x, siblingDate.x);
  assert.ok(vote.y + vote.h < date.y && date.y + date.h < siblingDate.y);
  assert.ok(first.y + first.h < second.y);
  const positions = scene => scene.map(({ x, y, w, h }) => [x, y, w, h]);
  assert.deepEqual(positions(prepareMermaidScene(source).objects), positions(scene));
  const restored = copyObjects(scene.map(node => ({ ...node, frameParentId: 'cadre-atelier' })), undefined,
    { restoreExternalFrameParents: true });
  assert.ok(restored.every(node => scene.every(original => original.id !== node.id)));
  assert.ok(restored.every(node => node.frameParentId === 'cadre-atelier'));
  assert.deepEqual(restored.map(node => restored.find(nodeById => nodeById.id === node.mindMapParentId)?.text ?? null),
    [null, root.text, first.text, first.text, root.text, second.text]);
  assert.equal(prepareMermaidScene('flowchart LR\nA-->B').summary, '2 formes, 1 lien');
});

test('mindmap reports the source line for ambiguous roots, repeated identifiers and unsupported syntax', () => {
  for (const [body, message] of [
    ['Root\nAnother', /Ligne 3 — .*racine/u],
    ['Root\n\tBranche', /Ligne 3 — .*espaces/u],
    ['Root\n  Branche\n \uFEFF   Enfant', /Ligne 4 — .*espaces/u],
    ['Root\n id[Un]\n id(Deux)', /Ligne 4 — .*identifiant/iu],
    ['Root\n id))A((', /Ligne 3 — .*forme/u],
    ['Root\n id((A)', /Ligne 3 — .*forme/u],
    ['Root\n ::icon(fa fa-book)', /Ligne 3 — .*indisponible/u],
    ['Root\n :::important', /Ligne 3 — .*indisponible/u],
    ['Root\n style root fill:#afa', /Ligne 3 — .*indisponible/u],
    ['Root\n %%{init: {}}%%', /Ligne 3 — .*indisponible/u],
    ['Root\n id["`**A**`"]', /Ligne 3 — .*texte/u],
    ['Root\n <img src="local">', /Ligne 3 — .*texte/u],
  ]) {
    assert.throws(() => prepareMermaidScene('mindmap\n' + body), message);
  }
  assert.throws(() => prepareMermaidScene('mindmap\n%% commentaire'), /Ligne 1 — .*racine/u);
});

test('mindmap enforces UTF-8 bytes, code points, node count and tree depth before projecting', () => {
  const flat = count => 'mindmap\nRacine\n' + Array.from({ length: count }, (_, index) => ' Branche ' + (index + 1)).join('\n');
  assert.equal(parseMermaidMindmap(flat(199)).nodes.length, 200);
  assert.throws(() => parseMermaidMindmap(flat(200)), /Ligne 202 — .*200 nœuds/u);
  const deep = depth => 'mindmap\n' + Array.from({ length: depth + 1 }, (_, index) => ' '.repeat(index) + 'Nœud').join('\n');
  assert.equal(parseMermaidMindmap(deep(12)).nodes.at(-1).depth, 12);
  assert.throws(() => parseMermaidMindmap(deep(13)), /Ligne 15 — .*12 niveaux/u);
  assert.equal(parseMermaidMindmap('mindmap\n' + '🪵'.repeat(240)).nodes.length, 1);
  assert.throws(() => parseMermaidMindmap('mindmap\n' + '🪵'.repeat(241)), /Ligne 2 — .*240 caractères/u);
  assert.throws(() => parseMermaidMindmap('mindmap\nRacine\n%%' + 'é'.repeat(32_768)), /64 Kio/u);
});
