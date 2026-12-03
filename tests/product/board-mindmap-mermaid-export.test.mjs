import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { boardMindmapSelectionMermaid } from '../../src/board-mindmap-mermaid-export.ts';
import { deriveMindMapBranches, projectMindMapView } from '../../src/mind-map.ts';

const layout = new URL('../../src/mermaid-layout.ts', import.meta.url).href;
const hook = registerHooks({
  resolve(specifier, context, nextResolve) {
    return nextResolve(specifier === './shape-geometry' && context.parentURL === layout ? specifier + '.ts' : specifier, context);
  },
});
const { prepareMermaidScene } = await import('../../src/mermaid-scene.ts');
hook.deregister();

function node(id, mindMapParentId = null, fields = {}) {
  return { id, mindMapParentId, type: 'rect', x: 0, y: 0, w: 100, h: 48, text: id, ...fields };
}

function tree(objects) {
  return objects.map(object => [object.text, object.shape,
    object.mindMapParentId === null ? null : objects.findIndex(parent => parent.id === object.mindMapParentId)]);
}

test('the exported bytes preserve Unicode, silhouette, relative parents and stable sibling order', () => {
  const title = 'Atelier d’été [I] — 選択 👩‍💻';
  const branchLabel = 'Critères (A) [1] “publics”';
  const root = node('id-interne-racine', null, { shape: 'ellipse', text: title, linkUrl: 'https://example.test/a', x: 514 });
  const upper = node('id-interne-haut', root.id, { shape: 'rectangle', y: -70, text: branchLabel });
  const leaf = node('id-interne-détail', upper.id, { text: 'Suivi' });
  const second = node('id-interne-2', root.id, { y: 10, text: branchLabel });
  const third = node('id-interne-3', root.id, { y: 10, text: 'Troisième' });
  const unused = node('hors-sélection');
  const scene = Object.freeze([root, second, unused, leaf, third, upper].map(Object.freeze));
  const code = boardMindmapSelectionMermaid([third, upper, second, leaf, root], scene);
  assert.equal(code, [
    'mindmap',
    '  N1(("Atelier d’été [I] — 選択 👩‍💻"))',
    '    N2["Critères (A) [1] “publics”"]',
    '      N3("Suivi")',
    '    N4("Critères (A) [1] “publics”")',
    '    N5("Troisième")',
    '',
  ].join('\n'));
  assert.doesNotMatch(code, /id-interne|example\.test|514|hors-sélection/u);
  assert.equal(boardMindmapSelectionMermaid([root, upper, leaf, second, third], scene), code);
  const { objects, summary } = prepareMermaidScene(code);
  assert.equal(summary, '5 nœuds, 4 branches');
  assert.deepEqual(tree(objects), [
    [title, 'ellipse', null], [branchLabel, 'rectangle', 0], ['Suivi', 'rounded-rectangle', 1],
    [branchLabel, 'rounded-rectangle', 0], ['Troisième', 'rounded-rectangle', 0],
  ]);
  assert.equal(deriveMindMapBranches(objects).length, 4);
  assert.ok(objects.every(object => scene.every(source => object.id !== source.id)));
  assert.equal(boardMindmapSelectionMermaid(objects, objects), code);
});

test('only the selected complete subtree is emitted and a single root or leaf has zero branches', () => {
  const root = node('racine-origine');
  const upper = node('branche choisie', root.id);
  const detail = node('feuille choisie', upper.id);
  const sibling = node('autre branche', root.id);
  const scene = [root, upper, detail, sibling];
  const code = boardMindmapSelectionMermaid([detail, upper], scene);
  assert.doesNotMatch(code, /racine-origine|autre branche/u);
  const subtree = prepareMermaidScene(code);
  assert.equal(subtree.summary, '2 nœuds, 1 branche');
  assert.deepEqual(tree(subtree.objects), [
    [upper.text, 'rounded-rectangle', null],
    [detail.text, 'rounded-rectangle', 0],
  ]);
  assert.equal(deriveMindMapBranches(subtree.objects).length, 1);

  const onlyRoot = node('racine seule');
  for (const [chosen, fullScene] of [[detail, scene], [onlyRoot, [onlyRoot]]]) {
    const { objects, summary } = prepareMermaidScene(boardMindmapSelectionMermaid([chosen], fullScene));
    assert.equal(summary, '1 nœud, 0 branches');
    assert.deepEqual(tree(objects), [[chosen.text, 'rounded-rectangle', null]]);
    assert.equal(deriveMindMapBranches(objects).length, 0);
  }
});

test('mixed, incomplete, duplicate, hidden and disconnected selections fail atomically', () => {
  const root = node('racine');
  const branch = node('branche', root.id);
  const leaf = node('détail', branch.id);
  const other = node('autre racine');
  const ordinary = { ...other, mindMapParentId: undefined, id: 'forme' };
  const scene = [root, branch, leaf, other, ordinary];
  const folded = projectMindMapView(scene, new Set([branch.id]));
  assert.throws(() => boardMindmapSelectionMermaid([root, branch, leaf], scene, folded.hidden), /masqués/u);
  assert.throws(() => boardMindmapSelectionMermaid([branch], scene, folded.hidden), /tous les nœuds/u);
  assert.throws(() => boardMindmapSelectionMermaid([root, branch, leaf, ordinary], scene), /carte mentale/u);
  assert.throws(() => boardMindmapSelectionMermaid([root, branch, leaf, other], scene), /une seule carte/u);
  assert.throws(() => boardMindmapSelectionMermaid([root, root], scene), /double/u);
  assert.throws(() => boardMindmapSelectionMermaid([root], [...scene, root]), /double/u);
  assert.throws(() => boardMindmapSelectionMermaid([root, leaf], scene), /tous les nœuds/u);
});

test('broken native relations, mismatched nodes and cycles cannot escape validation', () => {
  const orphan = node('orphelin', 'parent-absent');
  const ordinaryParent = { ...node('parent-absent'), mindMapParentId: undefined };
  assert.throws(() => boardMindmapSelectionMermaid([orphan], [orphan]), /parenté/u);
  assert.throws(() => boardMindmapSelectionMermaid([orphan], [orphan, ordinaryParent]), /parenté/u);
  assert.throws(() => boardMindmapSelectionMermaid([orphan], []), /indisponible/u);
  assert.throws(() => boardMindmapSelectionMermaid([orphan], [{ ...orphan, type: 'ellipse' }]), /indisponible/u);
  for (const parent of ['', 0, orphan.id]) {
    const damaged = { ...orphan, mindMapParentId: parent };
    assert.throws(() => boardMindmapSelectionMermaid([damaged], [damaged]), /parenté/u);
  }
  const first = node('cycle-a', 'cycle-b');
  const second = node('cycle-b', 'cycle-a');
  const root = node('racine');
  assert.throws(() => boardMindmapSelectionMermaid([first, second], [first, second]), /racine|cycle/u);
  assert.throws(() => boardMindmapSelectionMermaid([root, second, first], [root, first, second]), /racine|cycle/u);
});

test('unsafe portable labels and unrepresentable silhouettes fail without changing text', () => {
  const leaf = text => node('n', null, { text });
  for (const text of ['', ' ', ' Bord', 'Bord ', 'Ligne\nsuivante', 'Ligne\rseule', 'Ligne\u2028suivante',
    'Code\t25', 'mot "cité"', 'chemin\\dossier', 'code \u0060text\u0060', '<b>balise</b>', '[lien](https://example.test)',
    'Numéro #34;', '&amp;', 'R&D', '%%{ a }%%', 'Code ﬂ°34', 'Code ¶ß', '$$25$$', 'caractère\u0000', 'caractère\uFEFFvertical', '\ud800']) {
    assert.throws(() => boardMindmapSelectionMermaid([leaf(text)], [leaf(text)]), /libellé/u);
  }
  for (const shape of ['diamond', 'star', 'triangle']) {
    const unsupported = node('n', null, { shape });
    assert.throws(() => boardMindmapSelectionMermaid([unsupported], [unsupported]), /silhouette/u);
  }
  const long = leaf('🚀'.repeat(240));
  assert.equal(prepareMermaidScene(boardMindmapSelectionMermaid([long], [long])).objects[0].text, long.text);
  const tooLong = leaf('🚀'.repeat(241));
  assert.throws(() => boardMindmapSelectionMermaid([tooLong], [tooLong]), /240 caractères/u);
});

test('node, relative depth and UTF-8 byte limits are inclusive', () => {
  const root = node('racine');
  const leaves = Array.from({ length: 200 }, (_, index) => node('feuille-' + index, root.id));
  const exactCount = [root, ...leaves.slice(0, 199)];
  assert.equal(prepareMermaidScene(boardMindmapSelectionMermaid(exactCount, exactCount)).objects.length, 200);
  assert.throws(() => boardMindmapSelectionMermaid([root, ...leaves], [root, ...leaves]), /200 nœuds/u);

  const path = [root];
  for (let depth = 1; depth <= 13; depth++) path.push(node('profondeur-' + depth, path.at(-1).id));
  const atDepth = path.slice(1);
  assert.equal(prepareMermaidScene(boardMindmapSelectionMermaid(atDepth, path)).objects.length, 13);
  assert.throws(() => boardMindmapSelectionMermaid(path, path), /12 niveaux/u);

  const bytes = text => new TextEncoder().encode(text).byteLength;
  const baseline = [root, ...leaves.slice(0, 100)].map(object => ({ ...object, text: 'a' }));
  let remaining = 65536 - bytes(boardMindmapSelectionMermaid(baseline, baseline));
  const exactBytes = baseline.map(object => {
    const chunk = Math.min(remaining, 956);
    remaining -= chunk;
    return { ...object, text: 'a' + '🚀'.repeat(Math.floor(chunk / 4)) + 'a'.repeat(chunk % 4) };
  });
  assert.equal(remaining, 0);
  const largest = boardMindmapSelectionMermaid(exactBytes, exactBytes);
  assert.equal(bytes(largest), 65536);
  assert.equal(prepareMermaidScene(largest).objects.length, exactBytes.length);
  exactBytes.at(-1).text += 'z';
  assert.throws(() => boardMindmapSelectionMermaid(exactBytes, exactBytes), /64 Kio/u);
});

test('Mermaid markdown formatting and renderer shorthand are refused without rejecting ordinary bracketed Unicode', () => {
  const formatAsNode = text => node('portable', null, { text });
  for (const text of [
    '**Préparer**', '_Préparer_', '__Priorité__', '*Accent*', '~~Brouillon~~', '[](/destination)',
    '[[Voir]](https://example.test)', '[repère]: /destination', '- Étape', '1) Préparer', '- - -',
    'Icône fas:fa-list', 'Lire https://example.test', 'Voir www.example.test', 'Écrire à contact@example.test',
  ]) {
    const candidate = formatAsNode(text);
    assert.throws(() => boardMindmapSelectionMermaid([candidate], [candidate]), /libellé/u, text);
  }
  for (const text of ['Réunion [I] — 判定 🇫🇷', 'Choix (A) [1] « éligible »', 'A + B - C', '20 % (série [A])']) {
    const candidate = formatAsNode(text);
    const exported = boardMindmapSelectionMermaid([candidate], [candidate]);
    assert.equal(prepareMermaidScene(exported).objects[0].text, text);
  }
});
