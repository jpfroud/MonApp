import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findActions } from '../../src/actions/understand.ts';
import { withEverydayWords } from '../../src/actions/everyday-words.ts';

const items = withEverydayWords(['Crayon', 'Gomme', 'Exporter en PDF', 'Exporter en PNG', 'Question à choix', 'Activités', 'Apparence du tableau', 'Rassembler les participants ici', 'Chronologie du tableau',
  'Vue Kanban', 'Table des cartes', 'Panneau Images', 'Partager', 'Tout afficher', 'Personnes', 'Insérer un diagramme Mermaid', 'Créer une carte mentale', 'Importer un CSV', 'Post-it', 'Présenter']
  .map(label => ({ icon: 'more', group: 'Ouvrir', label, action() {} })));

for (const [query, label] of Object.entries({ dessin: 'Crayon', dessiner: 'Crayon', effacer: 'Gomme', imprimer: 'Exporter en PDF', sondage: 'Question à choix', poll: 'Question à choix', 'couleur du fond': 'Apparence du tableau',
  'réunir tout le monde': 'Rassembler les participants ici', 'suivez-moi': 'Rassembler les participants ici', frise: 'Chronologie du tableau', calendrier: 'Chronologie du tableau', 'tâche': 'Vue Kanban', gif: 'Panneau Images',
  visiteur: 'Partager', 'zoom': 'Tout afficher', 'mindmap': 'Créer une carte mentale', 'schéma': 'Insérer un diagramme Mermaid' })) {
  test(`« ${query} » propose « ${label} »`, () => assert.equal(findActions(items, query)[0]?.label, label));
}
test('le nom exact d’une commande passe avant un mot voisin', () => {
  assert.equal(findActions(items, 'présenter')[0].label, 'Présenter');
  assert.equal(findActions(items, 'personnes')[0].label, 'Personnes');
});
