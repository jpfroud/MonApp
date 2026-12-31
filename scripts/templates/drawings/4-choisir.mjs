import { hues, ink } from '../kit.mjs';

const blank = (rows, columns) => Array.from({ length: rows }, () => Array(columns).fill(''));

/** Deux axes, quatre zones : l’axe horizontal sous les zones, l’axe vertical à leur gauche. */
function quadrants(b, x, w, h, [top, bottom], across, up) {
  const zones = [...top, ...bottom].map(([title, hue, hint], index) => {
    const left = x + index % 2 * (w + 24), y = Math.floor(index / 2) * (h + 24);
    const zone = b.zone(left, y, w, h, title, hue);
    b.text(left + 24, y + 60, w - 48, hint, { size: 20, color: hues[hue].ink, zone });
    return zone;
  });
  const bottomLine = 2 * h + 24;
  b.line(x, bottomLine + 28, x + 2 * w + 24, bottomLine + 28, { color: ink, width: 4, end: 'arrow' });
  b.text(x, bottomLine + 40, 2 * w + 24, across, { size: 22, bold: true, align: 'center' });
  b.line(x - 28, bottomLine, x - 28, 0, { color: ink, width: 4, end: 'arrow' });
  b.text(x - 190, h - 24, 148, up, { size: 22, bold: true, align: 'right' });
  return zones;
}

export default {
  'impact-effort': {
    name: ['Impact et effort', 'Impact and effort'],
    description: ['Classer des idées selon ce qu’elles apportent et ce qu’elles coûtent, pour savoir par où commencer.', 'Sort ideas by what they bring and what they cost, to know where to start.'],
    category: 'prioritizing', also: ['ideas', 'agile', 'project'],
    time: [30, 45], people: [3, 8],
    keywords: ['matrice priorités gains rapides valeur coût 2x2 décider', 'matrix priorities quick wins value cost 2x2 decide'],
    draw(b) {
      const W = 1888;
      b.header(W, ['Impact et effort', 'Impact and effort'], ['Placez d’abord chaque idée de bas en haut selon son impact, puis de gauche à droite selon l’effort. Comparez, ne notez pas.', 'Place each idea bottom to top by impact first, then left to right by effort. Compare rather than score.']);
      const ideas = b.grid(0, 0, 2, ['Idées à classer', 'Ideas to sort'], 'yellow', [['Une idée par post-it', 'One idea per note'], '', '', '', '', '', '', '', '', '']);
      quadrants(b, 640, 612, 460, [[[['À faire tout de suite', 'Do right away'], 'green', ['Beaucoup d’effet pour peu d’effort', 'A lot of effect for little effort']], [['À préparer', 'Plan ahead'], 'blue', ['Vaut l’effort, avec un plan', 'Worth the effort, with a plan']]], [[['Si le temps le permet', 'If time allows'], 'gray', ['Facile, mais change peu', 'Easy, but changes little']], [['À laisser de côté', 'Set aside'], 'pink', ['Coûte plus que cela n’apporte', 'Costs more than it brings']]]], ['Effort', 'Effort'], ['Impact', 'Impact']);
      return ideas;
    },
  },
  'priorites-moscow': {
    name: ['Priorités MoSCoW', 'MoSCoW priorities'],
    description: ['Répartir les demandes entre indispensable, important, souhaitable et pas cette fois.', 'Sort requests into must have, should have, could have and won’t have this time.'],
    category: 'prioritizing', also: ['agile', 'project'],
    time: [45, 60], people: [3, 8],
    keywords: ['must should could won’t besoins exigences périmètre arbitrage', 'must should could requirements scope trade-offs'],
    draw(b) {
      const W = 1720;
      b.header(W, ['Priorités MoSCoW', 'MoSCoW priorities'], ['Pour chaque demande, posez la question de la colonne. Si l’indispensable dépasse la moitié du temps prévu, recommencez.', 'For each request, ask the question above the column. If the must-haves take more than half the time, start again.']);
      const columns = [[['Indispensable', 'Must have'], 'pink', ['Sans cela, peut-on ouvrir ? Non.', 'Can we launch without it? No.'], ['Une obligation, une sécurité', 'A legal duty, a safety need']], [['Important', 'Should have'], 'orange', ['Peut-on ouvrir sans ? Oui, avec une gêne réelle.', 'Can we launch without it? Yes, but it hurts.'], ['Utile à la plupart', 'Useful to most people']],
        [['Souhaitable', 'Could have'], 'blue', ['Est-ce un plus, si le temps le permet ?', 'Is it a bonus, if time allows?'], ['Un confort', 'A nice touch']], [['Pas cette fois', 'Won’t have this time'], 'gray', ['Peut-on le dire clairement à ceux qui le demandent ?', 'Can we say so clearly to those who asked?'], ['À revoir plus tard', 'To revisit later']]];
      columns.forEach(([title, hue, question, hint], index) => {
        const x = index * 440;
        b.text(x + 4, 0, 392, question, { size: 20, color: hues[hue].ink });
        b.grid(x, 72, 2, title, hue, [hint, '', '', '', '', '', '', '']);
      });
    },
  },
  swot: {
    name: ['Analyse SWOT', 'SWOT analysis'],
    description: ['Forces, faiblesses, opportunités et menaces, puis ce que l’on décide d’en faire.', 'Strengths, weaknesses, opportunities and threats, then what we decide to do about them.'],
    category: 'strategy', also: ['project'],
    time: 60, people: [3, 10],
    keywords: ['ffom forces faiblesses opportunités menaces diagnostic atouts', 'strengths weaknesses opportunities threats assessment'],
    draw(b) {
      const W = 1592;
      b.header(W, ['Analyse SWOT', 'SWOT analysis'], ['En haut, ce qui dépend de nous. Au milieu, ce qui vient de l’extérieur. En bas, ce que nous en faisons.', 'At the top, what depends on us. In the middle, what comes from outside. At the bottom, what we do about it.']);
      const parts = [[['Forces', 'Strengths'], 'green', ['Ce que nous faisons bien', 'What we do well']], [['Faiblesses', 'Weaknesses'], 'pink', ['Ce qui nous manque', 'What we lack']], [['Opportunités', 'Opportunities'], 'blue', ['Ce qui pourrait nous aider', 'What could help us']], [['Menaces', 'Threats'], 'orange', ['Ce qui pourrait nous gêner', 'What could get in our way']]];
      const made = parts.map(([title, hue, hint], index) => b.grid(index % 2 * 808, Math.floor(index / 2) * 285, 4, title, hue, [hint, '', '', '']));
      const width = made[0].w;
      const y = 2 * 285 + 8;
      const total = 808 + width;
      const next = b.zone(0, y, total, 296, ['Et maintenant ?', 'So what now?'], 'purple');
      const w = (total - 2 * 32 - 3 * 24) / 4;
      [['Quelle force saisit cette opportunité ?', 'Which strength seizes this opportunity?'], ['Quelle force répond à cette menace ?', 'Which strength answers this threat?'], ['Quelle faiblesse corriger d’abord ?', 'Which weakness to fix first?'], ['Quelle est la prochaine étape ?', 'What is the next step?']]
        .forEach((text, index) => b.note(32 + index * (w + 24), y + 80, text, 'purple', { zone: next, w, h: 184 }));
    },
  },
  'objectifs-resultats': {
    name: ['Objectifs et résultats clés (OKR)', 'Objectives and key results (OKR)'],
    description: ['Trois objectifs qui donnent envie, et pour chacun des résultats que l’on peut mesurer.', 'Three motivating objectives, each with results you can measure.'],
    category: 'strategy', also: ['agile', 'project'],
    time: 90, people: [3, 8],
    keywords: ['okr indicateurs cibles trimestre mesure ambition cap', 'okr indicators targets quarter measure goals'],
    draw(b) {
      const W = 1920, w = 616;
      b.header(W, ['Objectifs et résultats clés', 'Objectives and key results'], ['L’objectif dit où l’on va, sans chiffre. Les résultats clés disent comment on saura que l’on y est.', 'The objective says where you are going, without numbers. Key results say how you will know you have arrived.']);
      const hints = [['Rendre une démarche simple pour tous', 'Make a procedure simple for everyone'], ['Un objectif qui compte pour nos usagers', 'An objective that matters to the public'], ['Un objectif qui compte pour l’équipe', 'An objective that matters to the team']];
      hints.forEach((hint, index) => {
        const x = index * (w + 36), hue = ['blue', 'teal', 'purple'][index];
        const zone = b.zone(x, 0, w, 936, [`Objectif ${index + 1}`, `Objective ${index + 1}`], hue);
        b.note(x + 24, 72, hint, hue, { zone, w: w - 48, h: 168 });
        const example = index ? ['', '', ''] : [['Demandes complètes au premier envoi', 'Requests complete first time'], ['60 %', '60%'], ['85 %', '85%']];
        b.table(x + 24, 272, [328, 120, 120], [56, 96, 96, 96, 96], [[['Résultat clé', 'Key result'], ['Départ', 'Start'], ['Cible', 'Target']], example, ...blank(3, 3)], { hue, size: 20, center: [1, 2], zone });
        b.notes(zone, x + 24, 744, [['Première action', 'First action']], hue);
        b.text(x + 216, 784, w - 240, ['Où en sommes-nous ? À relire tous les mois, avec une note de confiance de 1 à 5.', 'Where are we? Review every month, with a confidence score from 1 to 5.'], { size: 20, zone });
      });
    },
  },
  'parties-prenantes': {
    name: ['Carte des parties prenantes', 'Stakeholder map'],
    description: ['Situer autour du projet ceux qui décident, ceux qui y travaillent et ceux qu’il concerne.', 'Place around the project those who decide, those who work on it and those it affects.'],
    category: 'strategy', also: ['project', 'research'],
    time: 45, people: [2, 6],
    keywords: ['acteurs partenaires influence cercle écosystème alliés communication', 'stakeholders partners influence circles ecosystem communication'],
    draw(b) {
      const W = 1960;
      b.header(W, ['Carte des parties prenantes', 'Stakeholder map'], ['Un post-it par personne ou par service. Plus il est près du centre, plus il pèse sur le projet.', 'One note per person or department. The closer to the center, the more weight they carry.']);
      const zone = b.zone(0, 0, 1180, 1190, ['Autour du projet', 'Around the project'], 'blue');
      const middle = 620;
      for (const [r, fill, stroke] of [[545, '#e2eefc', '#9dc0ea'], [400, '#c9dff8', '#7fabdf'], [250, '#a9cbf2', '#5c92d2']]) b.shape(590 - r, middle - r, 2 * r, 2 * r, '', { shape: 'ellipse', fill, stroke, zone });
      b.shape(502, middle - 88, 176, 176, ['Notre projet', 'Our project'], { shape: 'ellipse', fill: hues.blue.line, color: '#ffffff', size: 22, bold: true, zone });
      for (const [r, text] of [[545, ['Concernés', 'Affected']], [400, ['Contribuent', 'Contribute']], [250, ['Décident', 'Decide']]]) b.shape(500, middle - r + 14, 180, 44, text, { fill: '#ffffff', stroke: hues.blue.line, color: hues.blue.ink, size: 20, bold: true, zone });
      const small = { zone, w: 124, h: 124 };
      // Du centre au bord : chaque post-it tient dans son anneau.
      [[-156, 0, ['Direction', 'Leaders'], 'pink'], [156, 0, '', 'pink'], [-325, 0, ['Équipe projet', 'Project team'], 'orange'], [325, 0, '', 'orange'], [-162, 281, '', 'orange'], [162, 281, '', 'orange'],
        [-472, 0, ['Usagers', 'The public'], 'green'], [472, 0, '', 'green'], [-387, 271, ['Élus', 'Elected officials'], 'green'], [387, 271, '', 'green'], [-387, -271, '', 'green'], [387, -271, '', 'green']]
        .forEach(([dx, dy, text, hue]) => b.note(590 + dx - 62, middle + dy - 62, text, hue, small));
      b.table(1220, 0, [250, 250, 240], [60, ...Array(8).fill(102)], [[who, ['Ce qu’ils attendent', 'What they expect'], ['Prochain contact', 'Next contact']], ['', ['Des preuves, un délai, un service', 'Evidence, a deadline, a service'], ['Quand et comment', 'When and how']], ...blank(7, 3)], { hue: 'blue', size: 20 });
      const allies = b.zone(1220, 908, 740, 282, ['Qui avons-nous oublié ?', 'Who have we forgotten?'], 'yellow');
      b.notes(allies, 1248, 986, [['Ceux qui ne viennent jamais aux réunions', 'Those who never come to meetings'], '', ''], 'yellow');
    },
  },
};
const who = ['Qui', 'Who'];
