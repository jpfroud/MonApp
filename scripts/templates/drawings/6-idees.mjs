import { hues } from '../kit.mjs';

export default {
  'remue-meninges': {
    name: ['Remue-méninges', 'Brainstorm'],
    description: ['Beaucoup d’idées en peu de temps, rapprochées par thème, puis trois pistes à garder.', 'Many ideas in little time, grouped by theme, then three to take forward.'],
    category: 'ideas', also: ['design-thinking', 'meetings'],
    time: [30, 45], people: [4, 12],
    keywords: ['brainstorming idéation créativité affinités regroupement vote idées', 'brainstorming ideation creativity affinity clustering vote'],
    draw(b) {
      const W = 1720;
      b.header(W, ['Remue-méninges', 'Brainstorm'], ['Une question claire, le plus d’idées possible, aucun jugement avant la fin.', 'One clear question, as many ideas as possible, no judging until the end.']);
      const y = b.steps(0, 0, W, [['Écrivez la question avec l’équipe.', 'Write the question with the team.'], ['Huit minutes en silence, une idée par post-it.', 'Eight minutes in silence, one idea per note.'], ['Glissez les idées proches dans un même thème.', 'Drag similar ideas into the same theme.'], ['Votez, puis gardez trois pistes.', 'Vote, then keep three ideas.']], 'blue') + 36;
      b.shape(0, y, W, 132, ['Comment pourrions-nous… pour… ?', 'How might we… for…?'], { fill: hues.yellow.note, stroke: hues.yellow.line, size: 36, bold: true });
      const top = y + 132 + 36;
      const ideas = b.grid(0, top, 5, ['Toutes les idées', 'All ideas'], 'blue', [['Une idée par post-it', 'One idea per note'], ['Même la plus folle', 'Even the wildest one'], ...Array(13).fill('')]);
      ['purple', 'teal', 'orange'].forEach((hue, index) => b.grid(1016 + index * 248, top, 1, [`Thème ${index + 1}`, `Theme ${index + 1}`], hue, ['', '', '']));
      const kept = b.zone(0, ideas.bottom + 36, W, 296, ['Nos trois pistes', 'Our three picks'], 'green');
      const w = (W - 64 - 48) / 3;
      [1, 2, 3].map(number => [`Piste ${number} : l’idée, qui l’essaie, le premier pas`, `Pick ${number}: the idea, who tries it, the first step`]).forEach((text, index) => b.note(32 + index * (w + 24), ideas.bottom + 36 + 80, text, 'green', { zone: kept, w, h: 184 }));
    },
  },
  'carte-mentale': {
    name: ['Carte mentale', 'Mind map'],
    description: ['Un sujet au centre, des branches autour : pour déplier une idée ou préparer un document.', 'One topic in the middle, branches around it: to unfold an idea or prepare a document.'],
    category: 'ideas', also: ['learning', 'planning'],
    time: 30, people: [1, 8],
    keywords: ['mind map arborescence branches plan synthèse schéma heuristique', 'mind map tree branches outline summary'],
    draw(b) {
      const W = 1720;
      b.header(W, ['Carte mentale', 'Mind map'], ['Écrivez le sujet au centre. Choisissez un nœud et cliquez sur son + pour ajouter une branche.', 'Write the topic in the middle. Select a node and click its + to add a branch.']);
      const root = b.node(690, 390, 340, ['Notre sujet', 'Our topic'], undefined, { h: 120, fill: '#1f3547', stroke: '#1f3547', size: 32, bold: true });
      root.textColor = '#ffffff';
      const branches = [[['Pourquoi ?', 'Why?'], [['Le constat', 'What we see'], ['Le but', 'The goal'], ['Ce qui se passe sinon', 'What happens otherwise']]], [['Pour qui ?', 'For whom?'], [['Les usagers', 'The public'], ['Les équipes', 'Our teams'], ['Les partenaires', 'Partners']]], [['Comment ?', 'How?'], [['Les étapes', 'Steps'], ['Les moyens', 'Resources'], ['Les outils', 'Tools']]],
        [['Quand ?', 'When?'], [['Le premier pas', 'First step'], ['Les dates à tenir', 'Dates to meet'], ['Le bilan', 'Review']]], [['Avec quoi ?', 'With what?'], [['Ce qui existe déjà', 'What already exists'], ['Ce qui manque', 'What is missing'], ['Le budget', 'Budget']]], [['Et si ?', 'What if?'], [['Les risques', 'Risks'], ['Les questions ouvertes', 'Open questions'], ['Le plan B', 'Plan B']]]];
      branches.forEach(([text, leaves], index) => {
        const right = index < 3, y = index % 3 * 312;
        const branch = b.node(right ? 1130 : 390, y + 104, 200, text, root, { h: 68, size: 22, bold: true });
        leaves.forEach((leaf, rank) => b.node(right ? 1420 : 0, y + rank * 104, 300, leaf, branch, { h: 68 }));
      });
      b.colorBranches();
    },
  },
};
