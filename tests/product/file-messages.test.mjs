import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readMural, readMuralFolder } from '../../src/mural-import/mural-folder.ts';
import { fadeLongText } from '../../src/note-overflow.ts';

test('sous une opacité, la dernière ligne d’un texte trop long n’est pas foncée par un papier repeint', () => {
  const painted = globalAlpha => {
    let fills = 0;
    fadeLongText({ globalAlpha, createLinearGradient: () => ({ addColorStop() {} }), save() {}, restore() {}, fillRect() { fills += 1; } }, { x: 0, y: 0, width: 100, height: 60 }, 4, 20, '#fff1a5');
    return fills;
  };
  assert.deepEqual([painted(1), painted(0.5)], [1, 0]);
});

test('un tableau de Mural abîmé le dit, sans accuser tout le dossier', async () => {
  const directory = 'a'.repeat(32);
  const file = (path, text) => Object.defineProperty(new File([text], path.split('/').at(-1)), 'webkitRelativePath', { value: `export/${path}` });
  const index = { format: 'canevif-mural-export', version: 1, workspaces: [], rooms: [], murals: [{ id: 'm1', directory, title: 'Abîmé', state: 'saved' }] };
  const folder = await readMuralFolder([file('export.json', JSON.stringify(index)), file(`murals/${directory}/mural.json`, '{"format":"canevif-mu')]);
  await assert.rejects(readMural(folder, folder.entries[0]), /fichier de ce tableau est abîmé/u);
  await assert.rejects(readMuralFolder([file('export.json', '{')]), /ne vient pas de l’outil/u);
});
