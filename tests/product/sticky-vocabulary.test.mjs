import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

const folder = new URL('../../src/i18n/en/', import.meta.url);
const texts = readdirSync(folder).filter(name => name.endsWith('.json')).flatMap(name =>
  Object.entries(JSON.parse(readFileSync(new URL(name, folder), 'utf8'))).flatMap(([french, english]) =>
    (typeof english === 'string' ? [english] : Object.values(english)).map(text => ({ name, french, english: String(text) }))));
const note = /(?<![{\p{L}])notes?(?![}\p{L}])/iu;

test('un post-it s’appelle partout « sticky note » en anglais', () => {
  assert.deepEqual(texts.filter(({ french, english }) => /post-it/iu.test(french) && note.test(english.replace(/(?:sticky|speaker) notes?/giu, ''))), []);
});

test('en français, « note » ne nomme jamais un post-it', () => {
  // Texte du présentateur, note d’une échelle, remarque d’un diagramme, note de musique, mots cherchés dans l’aide.
  const others = /présentat|présentateur|Votre note|\| \{count\} notes|autonumber|note commune|Mermaid|sequenceDiagram|⟦remarque⟧|Note de passage|La barre s’efface|Notes privées de la zone|[Nn]otes? enregistrée|Enregistrer les notes|Chargement des notes|Les notes sont temporairement|sa note avant|Les notes ou la zone|texte de la note|dans un autre onglet|note ou de zone/u;
  const searched = ({ name, french }) => name === 'help.json' && !/^\p{Lu}|^«/u.test(french);
  assert.deepEqual(texts.filter(entry => note.test(entry.french) && !others.test(entry.french) && !searched(entry)).map(({ french }) => french), []);
});
