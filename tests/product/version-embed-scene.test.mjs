import assert from 'node:assert/strict';
import test from 'node:test';
import { frameHierarchyLimits } from '../../server/frame-hierarchy.mjs';
import { projectVersionEmbedFrame } from '../../server/version-embed-scene.mjs';

const frame = (id, extra = {}) => ({
  id, type: 'frame', x: 20, y: 40, w: 500, h: 300, ...extra,
});
const object = (id, type, frameParentId, extra = {}) => ({
  id, type, x: 35, y: 55, w: 120, h: 60,
  ...(frameParentId === undefined ? {} : { frameParentId }), ...extra,
});

test('publishes a named nested frame and explicit descendants in snapshot order only', () => {
  const root = frame('shared', { frameParentId: 'outer', text: 'Vue de livraison' });
  const scene = [
    object('private-overlap', 'sticky', 'outer', { text: 'Texte privé superposé' }),
    object('shared-note', 'sticky', 'shared', { text: 'Note publiée', tags: ['Recette'], groupId: 'private-overlap' }),
    frame('outer', { text: 'Titre privé' }),
    frame('nested', { frameParentId: 'shared' }),
    object('nested-note', 'sticky', 'nested', { x: 3240, text: 'Objet rattaché hors emprise' }),
    root,
    object('legacy-overlap', 'text', undefined, { text: 'Texte sans rattachement' }),
  ];
  const before = structuredClone(scene);
  const projected = projectVersionEmbedFrame(scene, 'shared');
  assert.deepEqual(projected.map(item => item.id), ['shared-note', 'nested', 'nested-note', 'shared']);
  assert.deepEqual(projected.find(item => item.id === root.id),
    frame('shared', { text: 'Vue de livraison' }));
  assert.equal(projected[1].frameParentId, 'shared');
  assert.equal(projected[2].frameParentId, 'nested');
  assert.equal(projected[2].x, 3240);
  assert.deepEqual(projected[0].tags, ['Recette']);
  assert(!Object.hasOwn(projected[0], 'groupId'));
  assert(!JSON.stringify(projected).includes('privé'));
  assert.deepEqual(scene, before);
});

test('keeps internal connector geometry and removes external anchors and their dependents', () => {
  const scene = [
    frame('target'),
    object('origin', 'rect', 'target'),
    object('end', 'ellipse', 'target'),
    object('external', 'rect', undefined),
    object('crossing', 'connector', 'target', { fromId: 'origin', toId: 'external', text: 'Texte du lien écarté' }),
    object('dependent', 'arrow', 'target', { fromId: 'crossing' }),
    object('safe', 'connector', 'target', { fromId: 'origin', toId: 'end', lineAnchors: 'outline', linePattern: 'dashed',
      points: [{ x: 0, y: 0 }, { x: 120, y: 60 }] }),
    object('loop', 'connector', 'target', { fromId: 'origin', toId: 'origin' }),
    object('unattached', 'line', 'target', { points: [{ x: 1, y: 2 }, { x: 12, y: 16 }] }),
    object('stray-anchors', 'rect', 'target', { fromId: 'external', toId: 'end' }),
  ];
  const scoped = projectVersionEmbedFrame(scene, 'target');
  assert.deepEqual(scoped.map(item => item.id), ['target', 'origin', 'end', 'safe', 'loop', 'unattached', 'stray-anchors']);
  assert.deepEqual(scoped.find(item => item.id === 'safe'), scene.find(item => item.id === 'safe'));
  assert.deepEqual(scoped.find(item => item.id === 'loop'), scene.find(item => item.id === 'loop'));
  assert.deepEqual(scoped.find(item => item.id === 'unattached'), scene.find(item => item.id === 'unattached'));
  assert(!JSON.stringify(scoped).includes('external'));
  assert(!Object.hasOwn(scoped.at(-1), 'fromId'));
  assert(!Object.hasOwn(scoped.at(-1), 'toId'));
});

test('keeps only internal portable relationships and safe inline image data', () => {
  const image = 'data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=';
  const attachment = 'c0d707ea-e807-4a54-a00e-ea474a645f56';
  const assignee = '99767212-5988-44ac-bfa2-da47957fae50';
  const scene = [
    frame('target'),
    frame('private-frame'),
    frame('inside-frame', { frameParentId: 'target' }),
    object('private-mind', 'rect', undefined, { mindMapParentId: null, text: 'Branche privée' }),
    object('private-card', 'card', undefined, { text: 'Carte privée' }),
    object('public-card', 'card', 'target', { text: 'Carte publiée', cardAssigneeId: assignee }),
    object('next-card', 'card', 'target'),
    object('card-dependency', 'connector', 'target', { fromId: 'public-card', toId: 'next-card', cardDependency: true }),
    object('mirror-public', 'card', 'target', { cardMirrorOf: 'public-card' }),
    object('mirror-private', 'card', 'target', { cardMirrorOf: 'private-card' }),
    object('mind-root', 'rect', 'target', { mindMapParentId: 'private-mind', text: 'Racine visible' }),
    object('mind-child', 'rect', 'target', { mindMapParentId: 'mind-root' }),
    object('inside-prototype', 'rect', 'target', { prototypeTargetId: 'inside-frame' }),
    object('outside-prototype', 'rect', 'target', { prototypeTargetId: 'private-frame', linkUrl: 'https://example.test/' }),
    object('file', 'video', 'target', { attachmentId: attachment, text: 'Fichier vidéo' }),
    object('image', 'image', 'target', { url: image, imageAlt: 'Logo local' }),
    object('remote-image', 'image', 'target', { url: 'https://example.test/remote.png' }),
    object('svg-image', 'image', 'target', { url: 'data:image/svg+xml;base64,PHN2Zy8+' }),
    object('image-url-on-shape', 'rect', 'target', { url: image }),
  ];
  const projected = projectVersionEmbedFrame(scene, 'target');
  const byId = new Map(projected.map(item => [item.id, item]));
  assert.equal(byId.get('card-dependency').cardDependency, true);
  assert.equal(byId.get('card-dependency').toId, 'next-card');
  assert.equal(byId.get('mirror-public').cardMirrorOf, 'public-card');
  assert(!Object.hasOwn(byId.get('mirror-private'), 'cardMirrorOf'));
  assert.equal(byId.get('mind-root').mindMapParentId, null);
  assert.equal(byId.get('mind-child').mindMapParentId, 'mind-root');
  assert.equal(byId.get('inside-prototype').prototypeTargetId, 'inside-frame');
  assert(!Object.hasOwn(byId.get('outside-prototype'), 'prototypeTargetId'));
  assert(!Object.hasOwn(byId.get('outside-prototype'), 'linkUrl'));
  assert.equal(byId.get('file').attachmentId, null);
  assert.equal(byId.get('image').url, image);
  assert.equal(byId.get('image').imageAlt, 'Logo local');
  for (const id of ['remote-image', 'svg-image', 'image-url-on-shape']) assert(!Object.hasOwn(byId.get(id), 'url'));
  const bytes = JSON.stringify(projected);
  for (const hidden of ['private-frame', 'private-card', 'private-mind', 'example.test', attachment, assignee]) {
    assert(!bytes.includes(hidden));
  }
});

test('fails closed for an invalid root, duplicate IDs, frame cycles, unknown fields and excessive branches', () => {
  const root = frame('root');
  const leaf = object('leaf', 'sticky', 'root');
  assert.equal(projectVersionEmbedFrame([root, leaf], 'absent'), null);
  assert.equal(projectVersionEmbedFrame([root, leaf], 'leaf'), null);
  assert.equal(projectVersionEmbedFrame([root, root], 'root'), null);
  assert.equal(projectVersionEmbedFrame([
    frame('root', { frameParentId: 'child' }), frame('child', { frameParentId: 'root' }),
  ], 'root'), null);
  assert.equal(projectVersionEmbedFrame([root, leaf, object('invalid', 'text', 'leaf')], 'root'), null);
  assert.equal(projectVersionEmbedFrame([root, { ...leaf, newerPrivateMetadata: 'raw' }], 'root'), null);
  const { members } = frameHierarchyLimits;
  const large = [root, ...Array.from({ length: members }, (_, index) => object('leaf-' + index, 'sticky', 'root'))];
  assert.equal(projectVersionEmbedFrame(large.slice(0, -1), 'root').length, members);
  assert.equal(projectVersionEmbedFrame(large, 'root'), null);
  const deep = [root, ...Array.from({ length: 13 }, (_, index) =>
    frame('frame-' + index, { frameParentId: index ? 'frame-' + (index - 1) : 'root' }))];
  assert.equal(projectVersionEmbedFrame(deep.slice(0, -1), 'root').length, 13);
  assert.equal(projectVersionEmbedFrame(deep, 'root'), null);
  assert.equal(projectVersionEmbedFrame([root, object('bad-mirror', 'card', 'root', {
    cardMirrorOf: 'private-card', text: 'Copie non normalisée',
  })], 'root'), null);
});
