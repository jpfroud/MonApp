import assert from 'node:assert/strict';
import { globSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

test('un texte posé sur le tableau, hors d’une zone, garde l’encre automatique : il se lit aussi sur le fond « Nuit »', () => {
  const files = globSync('server/templates/*.json');
  assert.ok(files.length > 20);
  for (const file of files) {
    const { scene } = JSON.parse(readFileSync(file, 'utf8'));
    assert.deepEqual(scene.objects.filter(object => object.type === 'text' && !object.frameParentId && object.textColor).map(({ text }) => text), [], file);
  }
});

test('aucun rang dans un modèle : un objet ajouté ensuite se pose devant', () => {
  for (const file of globSync('server/templates/*.json')) {
    assert.ok(JSON.parse(readFileSync(file, 'utf8')).scene.objects.every(object => !object.layer), file);
  }
});
