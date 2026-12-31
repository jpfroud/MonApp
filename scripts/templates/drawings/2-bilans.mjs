import { hues, ink } from '../kit.mjs';

const actionRows = [[['Une action, pas une intention', 'An action, not an intention'], '', ''], ['', '', ''], ['', '', '']];
const actionHead = [['Ce que nous décidons', 'What we decide'], ['Qui s’en charge', 'Who takes it on'], ['On en reparle le', 'We check in on']];

export default {
  'commencer-arreter-continuer': {
    name: ['Commencer, arrêter, continuer', 'Start, stop, continue'],
    description: ['Un bilan court : ce que l’équipe commence, arrête et garde, puis trois décisions.', 'A short retrospective: what the team starts, stops and keeps, then three decisions.'],
    category: 'reviewing', also: ['agile', 'meetings'],
    time: 25, people: [4, 10],
    keywords: ['rétrospective rétro bilan amélioration continue équipe', 'retrospective retro continuous improvement team'],
    draw(b) {
      const W = 1856;
      b.header(W, ['Commencer, arrêter, continuer', 'Start, stop, continue'], ['Pensez aux dernières semaines de travail ensemble.', 'Think about your last few weeks of working together.']);
      const y = b.steps(0, 0, W, [['Cinq minutes : chacun écrit, une idée par post-it.', 'Five minutes: everyone writes, one idea per note.'], ['Dix minutes : on lit et on rapproche ce qui se ressemble.', 'Ten minutes: read and group similar notes.'], ['Dix minutes : on choisit trois décisions, pas plus.', 'Ten minutes: choose three decisions, no more.']], 'gray') + 40;
      const columns = [[['Commencer', 'Start'], 'green', ['Ce qui nous manque et que l’on peut essayer', 'What we lack and could try']], [['Arrêter', 'Stop'], 'pink', ['Ce qui prend du temps sans rien apporter', 'What takes time and brings nothing']], [['Continuer', 'Continue'], 'blue', ['Ce qui marche et qu’il faut garder', 'What works and is worth keeping']]];
      const made = columns.map(([title, hue, hint], index) => b.grid(index * 632, y, 3, title, hue, [hint, '', '', '', '', '']));
      b.table(0, made[0].bottom + 40, [1056, 400, 400], [56, 72, 72, 72], [actionHead, ...actionRows], { hue: 'gray', size: 20 });
    },
  },
  'bilan-voilier': {
    name: ['Bilan en voilier', 'Sailboat retrospective'],
    description: ['Le vent qui pousse l’équipe, l’ancre qui la retient, les récifs à éviter et l’île à atteindre.', 'The wind that carries the team, the anchor that holds it back, the reefs to avoid and the island to reach.'],
    category: 'reviewing', also: ['agile', 'project'],
    time: 60, people: [4, 10],
    keywords: ['rétrospective bateau voilier ancre vent île récif rétro projet', 'retrospective boat sail anchor wind island rocks retro project'],
    draw(b) {
      const W = 1880;
      b.header(W, ['Bilan en voilier', 'Sailboat retrospective'], ['Votre équipe est le bateau. Commencez par l’île, puis le vent, l’ancre et les récifs. Un post-it par idée.', 'Your team is the boat. Start with the island, then the wind, the anchor and the reefs. One idea per note.']);
      const sea = b.zone(0, 0, W, 1160, ['Notre traversée', 'Our journey'], 'blue', { fill: '#eaf5fd', stroke: '#a9cdea' });
      const on = { zone: sea };
      const label = (x, y, w, text, hue) => b.shape(x, y, w, 52, text, { fill: hues[hue].line === '#d9b200' ? hues.yellow.ink : hues[hue].line, color: '#ffffff', size: 24, bold: true, ...on });
      b.shape(1704, 60, 112, 112, '', { shape: 'ellipse', fill: '#ffd23f', stroke: '#e8a400', ...on });
      b.shape(1240, 470, 580, 260, '', { shape: 'ellipse', fill: '#9bd3a0', stroke: '#5fa868', ...on });
      b.line(1660, 500, 1674, 414, { color: '#8a5a33', width: 12, zone: sea, layer: 1, bend: 0.12 });
      for (const [x, y, bend] of [[1600, 436, 0.3], [1616, 390, 0.3], [1722, 384, -0.3], [1744, 430, -0.3]]) b.line(1674, 412, x, y, { color: '#2a7f3f', width: 10, zone: sea, layer: 1, bend });
      b.shape(8, 600, W - 16, 552, '', { shape: 'rectangle', fill: '#b9dcf2', stroke: '#b9dcf2', ...on });
      b.line(938, 180, 938, 560, { color: '#6b4a2b', width: 10, zone: sea, layer: 1 });
      b.shape(956, 200, 190, 320, '', { shape: 'triangle', fill: '#ffffff', stroke: '#7d95a8', ...on });
      b.shape(780, 270, 144, 250, '', { shape: 'triangle', fill: '#ffdcb8', stroke: '#c25700', ...on });
      // La corde part de derrière la coque.
      b.line(806, 646, 632, 676, { color: '#33475a', width: 4, pattern: 'dashed', bend: 0.12, zone: sea, layer: 1 });
      b.shape(730, 540, 440, 110, ['Notre équipe', 'Our team'], { shape: 'trapezoid', figure: 'manual-operation', fill: '#8a4b20', stroke: '#6b3814', color: '#ffffff', size: 24, bold: true, ...on });
      const iron = { color: '#33475a', width: 9, zone: sea, layer: 1 };
      b.shape(608, 664, 28, 28, '', { shape: 'ellipse', fill: '#b9dcf2', stroke: '#33475a', strokeWidth: 6, ...on });
      b.line(622, 692, 622, 800, iron);
      b.line(594, 712, 650, 712, iron);
      b.line(574, 758, 670, 758, { ...iron, bend: 0.42 });
      label(40, 92, 520, ['Le vent : ce qui nous pousse', 'The wind: what carries us'], 'teal');
      b.notes(sea, 40, 164, [['Une aide, un outil, une habitude', 'Some help, a tool, a habit'], '', ''], 'teal');
      for (const [from, to, y] of [[620, 740, 200], [620, 710, 250], [620, 740, 300]]) b.line(from, y, to, y, { color: hues.teal.line, width: 5, end: 'arrow', zone: sea, layer: 1 });
      label(1240, 92, 420, ['L’île : notre but', 'The island: our goal'], 'green');
      b.notes(sea, 1240, 180, [['Ce que nous voulons atteindre', 'What we want to reach'], '', ''], 'green');
      label(120, 820, 570, ['L’ancre : ce qui nous retient', 'The anchor: what holds us back'], 'pink');
      b.notes(sea, 120, 892, [['Un frein, une attente', 'A brake, a delay'], '', ''], 'pink');
      for (const [x, y, w, h] of [[1190, 716, 130, 96], [1290, 690, 160, 122], [1420, 736, 120, 76]]) b.shape(x, y, w, h, '', { shape: 'triangle', fill: '#8b9aa6', stroke: '#5b7083', ...on });
      label(1190, 820, 560, ['Les récifs : les risques devant nous', 'The reefs: risks ahead'], 'purple');
      b.notes(sea, 1190, 892, [['Ce qui pourrait mal tourner', 'What could go wrong'], '', ''], 'purple');
      b.table(0, 1200, [1080, 400, 400], [56, 72, 72, 72], [actionHead, ...actionRows], { hue: 'gray', size: 20 });
    },
  },
  'cinq-pourquoi': {
    name: ['Cinq pourquoi', 'Five whys'],
    description: ['Partir d’un problème constaté et remonter, question après question, jusqu’à une cause que l’on peut corriger.', 'Start from an observed problem and work back, question by question, to something you can fix.'],
    category: 'solving', also: ['reviewing'],
    time: 30, people: [2, 6],
    keywords: ['5 pourquoi cause racine problème incident analyse qualité', '5 whys root cause problem incident analysis quality'],
    draw(b) {
      const W = 1900;
      b.header(W, ['Cinq pourquoi', 'Five whys'], ['Répondez par des faits, pas par des noms. Arrêtez-vous dès que la réponse est une chose que vous pouvez changer.', 'Answer with facts, not names. Stop as soon as the answer is something you can change.']);
      const start = b.zone(0, 0, 420, 330, ['Le problème', 'The problem'], 'pink');
      const problem = b.note(32, 84, ['Ce que l’on a constaté, où et quand', 'What was observed, where and when'], 'pink', { zone: start, w: 356, h: 214 });
      let last = problem;
      const widths = 252;
      const whys = [['Pourquoi est-ce arrivé ?', 'Why did it happen?'], ['Et pourquoi cela ?', 'And why was that?'], ['Pourquoi encore ?', 'And why is that?'], ['Qu’y a-t-il derrière ?', 'What lies behind it?'], ['Quelle est l’origine ?', 'Where does it start?']];
      whys.forEach((why, index) => {
        const x = 480 + index * 288, y = 40 + index * 150;
        b.badge(x, y, index + 1, 'blue');
        b.text(x + 54, y + 8, widths + 60, why, { size: 20, bold: true, color: hues.blue.ink });
        const answer = b.note(x, y + 56, index ? ['Parce que…', 'Because…'] : ['Parce que…', 'Because…'], 'blue', { w: widths, h: 150 });
        b.link(last, answer, { color: hues.blue.line });
        last = answer;
      });
      const end = b.zone(0, 590, 1240, 300, ['Ce que nous changeons', 'What we change'], 'green');
      const wide = { zone: end, w: 376, h: 184 };
      b.note(32, 674, ['La cause que nous pouvons corriger', 'The cause we can fix'], 'green', wide);
      b.note(432, 674, ['L’action, et qui la mène', 'The action, and who leads it'], 'green', wide);
      b.note(832, 674, ['Comment nous saurons que cela marche', 'How we will know it works'], 'green', wide);
    },
  },
  'causes-effet': {
    name: ['Causes et effet', 'Cause and effect'],
    description: ['Un schéma en arête de poisson pour chercher toutes les causes d’un problème avant d’agir.', 'A fishbone diagram to look for every cause of a problem before acting.'],
    category: 'solving', also: ['reviewing'],
    time: [45, 60], people: [3, 8],
    keywords: ['ishikawa arête de poisson 5m diagramme cause problème qualité', 'ishikawa fishbone diagram root cause problem quality'],
    draw(b) {
      const W = 2080;
      b.header(W, ['Causes et effet', 'Cause and effect'], ['Écrivez le problème à droite. Cherchez des causes dans chaque famille, puis entourez les deux ou trois qui pèsent le plus.', 'Write the problem on the right. Look for causes in each family, then mark the two or three that matter most.']);
      const middle = 500;
      b.line(20, middle, 1684, middle, { color: ink, width: 8, end: 'arrow' });
      b.shape(1700, middle - 130, 380, 260, ['Le problème, en une phrase', 'The problem, in one sentence'], { fill: hues.pink.note, stroke: hues.pink.line, color: hues.pink.ink, size: 28, bold: true });
      const families = [[['Personnes', 'People'], 'blue', ['Formation, effectif', 'Training, staffing']], [['Méthodes', 'Methods'], 'purple', ['Règle, étape, contrôle', 'Rule, step, check']], [['Outils', 'Tools'], 'teal', ['Logiciel, matériel', 'Software, equipment']],
        [['Information', 'Information'], 'orange', ['Donnée, consigne', 'Data, instructions']], [['Lieux et délais', 'Place and time'], 'green', ['Locaux, calendrier', 'Premises, schedule']], [['Organisation', 'Organization'], 'yellow', ['Décision, partage des rôles', 'Decision, split of roles']]];
      families.forEach(([title, hue, hint], index) => {
        const x = index % 3 * 564, above = index < 3;
        const color = hue === 'yellow' ? hues.yellow.ink : hues[hue].line;
        b.line(x + 130, above ? 56 : 944, x + 390, middle, { color, width: 5 });
        b.shape(x + 10, above ? 0 : 944, 260, 56, title, { fill: color, color: '#ffffff', size: 24, bold: true });
        // Les post-it suivent l’arête, du côté libre.
        const rows = above ? [[x + 266, 80], [x + 374, 272]] : [[x + 266, 752], [x + 374, 560]];
        b.note(rows[0][0], rows[0][1], hint, hue);
        b.note(rows[1][0], rows[1][1], '', hue);
        b.note(x + 10, above ? 272 : 560, '', hue);
      });
    },
  },
};
