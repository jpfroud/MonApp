import { blank, hues, ink } from '../kit.mjs';

export default {
  'urgent-important': {
    name: 'Urgent ou important (Eisenhower)|Urgent or important (Eisenhower)',
    description: 'Trier une longue liste en quatre : faire, planifier, confier ou laisser tomber.|Sort a long list into four: do, schedule, hand over or drop.',
    category: 'prioritizing', also: ['planning'],
    time: [15, 30], people: [1, 8],
    keywords: 'matrice eisenhower temps tâches déléguer planifier efficacité personnelle|eisenhower matrix time tasks delegate schedule personal productivity',
    draw(b) {
      const W = 1864, w = 635, h = 440, x0 = 610;
      b.header(W, 'Urgent ou important ?|Urgent or important?', 'Important : cela compte pour vos objectifs. Urgent : cela n’attendra pas demain. Peu de choses sont vraiment les deux.|Important: it matters for your goals. Urgent: it cannot wait until tomorrow. Few things are truly both.');
      const tasks = b.grid(0, 0, 2, 'Tout ce qui attend|Everything waiting', 'gray', ['Une tâche par post-it|One task per note', '', '', '', '', '', '', '', '', '']);
      const cells = [['Faire maintenant|Do now', 'pink', 'Bloquez l’heure qui vient|Block out the next hour'], ['Planifier|Schedule', 'green', 'Donnez-lui une date, sinon elle attendra|Give it a date, or it will wait forever'], ['Confier|Hand over', 'orange', 'À qui cela ferait-il progresser ?|Who would learn from doing it?'], ['Laisser tomber|Drop', 'gray', 'Dites-le à ceux qui l’attendent|Tell the people who expect it']];
      cells.forEach(([title, hue, hint], index) => {
        const x = x0 + index % 2 * w, y = 64 + Math.floor(index / 2) * (h + 20);
        const zone = b.zone(x, y, w - 20, h, title, hue);
        b.text(x + 24, y + 60, w - 68, hint, { size: 20, color: hues[hue].ink, zone });
      });
      b.band(x0, 0, w - 20, 48, 'Urgent|Urgent', 'gray'); b.band(x0 + w, 0, w - 20, 48, 'Pas urgent|Not urgent', 'gray');
      ['Important|Important', 'Peu important|Not important'].forEach((text, index) => b.band(432, 64 + index * (h + 20), 162, h, text, 'gray', { size: 20 }));
      return tasks;
    },
  },
  'pour-contre': {
    name: 'Pour et contre|Pros and cons',
    description: 'Peser une décision par écrit : arguments des deux côtés, poids de chacun et ce qui ferait changer d’avis.|Weigh a decision in writing: arguments on both sides, how much each one weighs, and what would change your mind.',
    category: 'prioritizing', also: ['meetings'],
    time: [20, 30], people: [1, 10],
    keywords: 'avantages inconvénients choix balance arguments décider|advantages disadvantages choice scales arguments decide',
    draw(b) {
      const W = 1800;
      b.header(W, 'Pour et contre|Pros and cons', 'Tout le monde cherche d’abord les « pour », puis tout le monde cherche les « contre ». Donnez ensuite un poids de 1 à 3 à chacun.|Everyone looks for the pros first, then everyone looks for the cons. Then weight each one from 1 to 3.');
      b.shape(300, 0, 1200, 100, 'Faut-il passer à la semaine de quatre jours ?|Should we move to a four-day week?', { fill: ink, color: '#ffffff', size: 30, bold: true });
      const scale = { color: '#5b7083', width: 10 };
      b.line(900, 100, 900, 200, scale);
      b.line(400, 170, 1400, 170, scale);
      b.line(420, 170, 420, 232, { ...scale, width: 4 }); b.line(1380, 170, 1380, 232, { ...scale, width: 4 });
      const sides = [['Pour|Pros', 'green', 0, [['Une journée sans réunion|A day with no meetings', '3'], ['Plus facile de recruter|Easier to hire', '2'], ['', ''], ['', ''], ['', '']]], ['Contre|Cons', 'pink', 920, [['L’accueil fermé un jour de plus|Front desk closed one more day', '3'], ['Des journées plus longues|Longer days', '1'], ['', ''], ['', ''], ['', '']]]];
      for (const [title, hue, x, rows] of sides) {
        const zone = b.zone(x, 232, 880, 700, title, hue);
        rows.forEach(([text, weight], index) => {
          b.note(x + 24, 304 + index * 122, text, hue, { zone, w: 700, h: 108 });
          b.shape(x + 744, 304 + index * 122, 108, 108, weight, { shape: 'ellipse', fill: '#ffffff', stroke: hues[hue].line, strokeWidth: 3, color: hues[hue].ink, size: 30, bold: true, zone });
        });
      }
      b.table(0, 964, [600, 600, 600], [56, 110], [['Notre décision|Our decision', 'Ce qui nous ferait changer d’avis|What would change our mind', 'Quand nous la reverrons|When we will review it'], ['', '', '']], { hue: 'gray', size: 20 });
    },
  },
  'matrice-decision': {
    name: 'Matrice de décision|Decision matrix',
    description: 'Comparer plusieurs options avec des critères pondérés, pour un choix que l’on saura expliquer.|Compare several options against weighted criteria, for a choice you can explain.',
    category: 'prioritizing', also: ['project'],
    time: [45, 60], people: [2, 8],
    keywords: 'critères pondération comparer options notes multicritère achat prestataire|criteria weighting compare options scores multi-criteria vendor selection',
    draw(b) {
      const W = 1900;
      b.header(W, 'Matrice de décision|Decision matrix', 'Fixez les critères et leur poids avant de regarder les options. Notez de 1 à 5, puis multipliez par le poids.|Set the criteria and their weight before looking at the options. Score from 1 to 5, then multiply by the weight.');
      const good = '#bfe6c8', fair = hues.yellow.note, weak = '#f9c0c6';
      const rows = [['Simple pour les usagers|Easy for users', '3', '5', '3', '4', ''], ['Coût sur trois ans|Cost over three years', '2', '2', '5', '3', ''], ['Prêt avant l’été|Ready before summer', '2', '3', '4', '2', ''], ['Facile à faire évoluer|Easy to improve later', '1', '4', '2', '5', ''], ['', '', '', '', '', ''], ['', '', '', '', '', ''], ['Total|Total', '', '29', '29', '27', '']];
      const fills = Object.fromEntries(rows.flatMap((row, r) => row.flatMap((cell, c) => r < 6 && c > 1 && cell ? [[`${r + 1}:${c}`, cell > 3 ? good : cell > 2 ? fair : weak]] : r === 6 ? [[`7:${c}`, '#e6edf4']] : [])));
      b.table(0, 0, [600, 200, 275, 275, 275, 275], [76, ...rows.map(() => 74)], [['Critère|Criterion', 'Poids|Weight', 'Option A : acheter|Option A: buy', 'Option B : adapter|Option B: adapt', 'Option C : bâtir|Option C: build', 'Option D|Option D'], ...rows], { hue: 'blue', size: 22, center: [1, 2, 3, 4, 5], fills, firstBold: true });
      const y = 76 + 7 * 74 + 32;
      b.box(0, y, W, 84, 'Deux totaux proches ? Le tableau ne choisit pas à votre place : il montre de quoi il faut parler.|Two totals close together? The table does not choose for you: it shows what you need to talk about.', 'yellow', { size: 24, bold: true });
      const made = [['Ce qui nous surprend|What surprises us', 'purple', 'L’option la moins chère est à égalité|The cheapest option comes out level'], ['Ce qu’il reste à vérifier|What we still need to check', 'orange', 'Le délai annoncé par le fournisseur|The supplier’s promised date'], ['Notre choix, et pourquoi|Our choice, and why', 'green', 'Nous choisissons…|We choose…']];
      made.forEach(([title, hue, hint], index) => {
        const w = 612, x = index * 644, zone = b.zone(x, y + 116, w, 264, title, hue);
        b.note(x + 24, y + 188, hint, hue, { zone, w: 272, h: 168 }); b.note(x + 316, y + 188, '', hue, { zone, w: 272, h: 168 });
      });
    },
  },
  'fiche-decision': {
    name: 'Fiche de décision|Decision record',
    description: 'Garder la trace d’un choix important : le contexte, les options écartées, qui a tranché et ce qui en découle.|Keep a record of an important choice: context, rejected options, who decided and what follows.',
    category: 'prioritizing', also: ['project', 'agile', 'meetings'],
    time: [20, 30], people: [1, 6],
    keywords: 'relevé décision adr trace arbitrage historique qui décide|decision log adr record rationale history who decides',
    draw(b) {
      const W = 1800;
      b.header(W, 'Fiche de décision|Decision record', 'Une fiche par décision. Dans un an, quelqu’un demandera « pourquoi avons-nous fait cela ? » : répondez-lui maintenant.|One page per decision. A year from now, someone will ask “why did we do that?”: answer them now.');
      b.band(0, 0, 420, 100, 'La décision|The decision', 'blue', { size: 28 });
      b.shape(440, 0, W - 440, 100, 'Nous gardons un accueil téléphonique, en plus du site|We keep a phone line, alongside the website', { stroke: hues.blue.line, strokeWidth: 3, size: 28, bold: true });
      b.table(0, 124, [450, 450, 450, 450], [52, 72], [['État|Status', 'Prise le|Made on', 'Qui a tranché|Who decided', 'Qui a été consulté|Who was consulted'], ['Proposée, prise ou remplacée|Proposed, made or replaced', '', '', '']], { hue: 'gray', size: 20 });
      const y = 280;
      const why = b.zone(0, y, 884, 300, 'Pourquoi fallait-il choisir ?|Why did we have to choose?', 'yellow');
      b.note(24, y + 72, 'Un usager sur cinq n’utilise pas le site|One user in five does not use the website', 'yellow', { zone: why, w: 408, h: 204 }); b.note(452, y + 72, '', 'yellow', { zone: why, w: 408, h: 204 });
      const because = b.zone(916, y, 884, 300, 'Ce qui a fait pencher la balance|What tipped the balance', 'green');
      b.note(940, y + 72, 'Personne ne doit être laissé de côté|Nobody should be left out', 'green', { zone: because, w: 408, h: 204 }); b.note(1368, y + 72, '', 'green', { zone: because, w: 408, h: 204 });
      b.table(0, y + 332, [560, 440, 440, 360], [56, 76, 76, 76], [['Options étudiées|Options considered', 'Pour|Pros', 'Contre|Cons', 'Retenue ?|Chosen?'], ['Fermer le téléphone|Close the phone line', 'Moins cher|Cheaper', 'Des usagers perdus|Users left behind', 'Non|No'], ['Garder les deux|Keep both', 'Chacun choisit|People can choose', 'Deux équipes à former|Two teams to train', 'Oui|Yes'], ['', '', '', '']], { hue: 'blue', size: 20, center: [3], fills: { '1:3': hues.pink.note, '2:3': hues.green.note } });
      b.actions(y + 332 + 284 + 32, W, { rows: 2, example: 'Annoncer la décision aux deux équipes|Tell both teams about the decision' });
    },
  },
  'arbre-decision': {
    name: 'Arbre de décision|Decision tree',
    description: 'Des questions auxquelles on répond par oui ou non, jusqu’à la bonne réponse. Pour décider toujours de la même façon.|Yes-or-no questions that lead to the right answer. For making the same call the same way every time.',
    category: 'diagrams', also: ['prioritizing', 'services'],
    time: [30, 45], people: [1, 6],
    keywords: 'oui non questions logique aiguillage règles schéma orientation|yes no questions logic routing rules flowchart triage',
    draw(b) {
      const W = 1900;
      b.header(W, 'Arbre de décision|Decision tree', 'Une question par losange, deux réponses possibles. Mettez en premier la question qui règle le plus de cas.|One question per diamond, two possible answers. Put first the question that settles the most cases.');
      const ask = (x, y, text) => b.shape(x, y, 380, 220, text, { shape: 'diamond', fill: hues.yellow.zone, stroke: hues.yellow.line, strokeWidth: 3, color: hues.yellow.ink, size: 20, bold: true });
      const end = (x, y, text, hue) => b.box(x, y, 300, 120, text, hue, { size: 22, bold: true, strokeWidth: 3 });
      const start = b.shape(780, 0, 340, 84, 'Une demande|A request', { figure: 'terminator', fill: ink, color: '#ffffff', size: 22, bold: true });
      const urgent = ask(760, 150, 'Y a-t-il un danger ?|Is anyone in danger?');
      const ours = ask(1100, 430, 'Est-ce notre rôle ?|Is it our job?');
      const known = ask(760, 710, 'Déjà vu ?|Seen before?');
      const call = end(300, 200, 'Appeler les secours|Call emergency services', 'pink');
      const pass = end(1600, 480, 'Orienter vers le bon service|Send to the right department', 'purple');
      const apply = end(300, 760, 'Suivre la fiche|Follow the guide', 'green');
      const talk = end(1140, 980, 'En parler au point du matin|Raise it at the morning meeting', 'blue');
      const yes = { text: 'Oui|Yes' }, no = { text: 'Non|No' };
      b.link(start, urgent, { sides: ['s', 'n'] });
      b.link(urgent, call, { ...yes, sides: ['w', 'e'] }); b.link(urgent, ours, { ...no, sides: ['e', 'n'] });
      b.link(ours, pass, { ...no, sides: ['e', 'w'] }); b.link(ours, known, { ...yes, sides: ['w', 'n'] });
      b.link(known, apply, { ...yes, sides: ['w', 'e'] }); b.link(known, talk, { ...no, sides: ['e', 'n'] });
      const tips = b.zone(0, 1140, W, 200, 'Pour construire le vôtre|To build your own', 'gray');
      ['Partez des cas réels de la semaine|Start from this week’s real cases', 'Pas plus de cinq questions de suite|No more than five questions in a row', 'Faites-le essayer par un nouveau collègue|Have a new colleague try it'].forEach((text, index) => b.shape(24 + index * 622, 1212, 608, 64, text, { stroke: hues.gray.note, size: 22, zone: tips }));
    },
  },
  'vote-gommettes': {
    name: 'Vote par gommettes|Dot voting',
    description: 'Départager une douzaine d’idées en cinq minutes : chacun pose ses points, puis on parle des écarts.|Narrow down a dozen ideas in five minutes: everyone places their dots, then you talk about the differences.',
    category: 'prioritizing', also: ['ideas', 'meetings'],
    time: [10, 15], people: [4, 20],
    keywords: 'voter points choix groupe multivote préférences départager|vote dots group choice multi-voting preferences shortlist',
    draw(b) {
      const W = 1880;
      b.header(W, 'Vote par gommettes|Dot voting', 'Relisez tout avant de voter. Trois points par personne, que l’on peut mettre sur la même idée. Personne ne commente pendant le vote.|Reread everything before voting. Three dots each, and you may put them all on one idea. No comments while voting.');
      const ideas = b.zone(0, 0, 1400, 880, 'Nos idées|Our ideas', 'yellow');
      const texts = ['Un guide de l’arrivant|A newcomer’s guide', 'Un déjeuner par mois|A monthly lunch', 'Une boîte à questions|A question box'];
      for (let index = 0; index < 8; index += 1) {
        const x = 24 + index % 4 * 342, y = 80 + Math.floor(index / 4) * 400;
        b.note(x, y, texts[index] ?? '', 'yellow', { zone: ideas, w: 326, h: 220 });
        b.shape(x, y + 230, 326, 130, '', { stroke: hues.yellow.note, zone: ideas });
      }
      [[60, 340, 'blue'], [110, 372, 'pink'], [170, 344, 'green'], [220, 384, 'blue'], [400, 350, 'pink']].forEach(([x, y, hue]) => b.shape(x, y, 34, 34, '', { shape: 'ellipse', fill: hues[hue].line, zone: ideas }));
      const reserve = b.zone(1432, 0, W - 1432, 460, 'Vos points|Your dots', 'gray');
      b.text(1456, 64, 400, 'Prenez trois points de la même couleur et glissez-les sous les idées.|Take three dots of the same color and drag them under the ideas.', { size: 20, color: ink, zone: reserve });
      ['blue', 'pink', 'green', 'orange', 'purple', 'teal'].forEach((hue, row) => { for (let dot = 0; dot < 9; dot += 1) b.shape(1458 + dot * 44, 168 + row * 46, 34, 34, '', { shape: 'ellipse', fill: hues[hue].line, zone: reserve }); });
      const talk = b.zone(1432, 484, W - 1432, 396, 'Avant de conclure|Before you conclude', 'purple');
      ['Une idée sans point mérite-t-elle une chance ?|Does an idea with no dots deserve a chance?', 'Qui a voté autrement, et pourquoi ?|Who voted differently, and why?'].forEach((text, index) => b.note(1456, 556 + index * 156, text, 'purple', { zone: talk, w: 400, h: 140 }));
      b.table(0, 912, [400, 1000, 480], [56, 68, 68, 68], [['Rang|Rank', 'Idée retenue|Chosen idea', 'Première étape|First step'], ['1', '', ''], ['2', '', ''], ['3', '', '']], { hue: 'gray', size: 20, center: [0] });
    },
  },
  'score-rice': {
    name: 'Score RICE|RICE score',
    description: 'Classer des projets avec quatre chiffres : personnes touchées, effet, confiance et effort.|Rank projects with four numbers: reach, impact, confidence and effort.',
    category: 'prioritizing', also: ['product', 'agile'],
    time: [30, 60], people: [2, 8],
    keywords: 'portée impact confiance effort calcul note backlog produit classement|reach impact confidence effort formula scoring backlog product ranking',
    draw(b) {
      const W = 1920;
      b.header(W, 'Score RICE|RICE score', 'Un chiffre honnête vaut mieux qu’un chiffre exact. Score = R × I × C ÷ E. Remplissez une colonne à la fois, pour toutes les idées.|An honest number beats an exact one. Score = R × I × C ÷ E. Fill in one column at a time, for every idea.');
      const terms = [['R', 'Portée|Reach', 'Combien de personnes en trois mois ?|How many people in three months?', 'blue'], ['I', 'Effet|Impact', '3 énorme · 2 fort · 1 moyen · 0,5 faible|3 huge · 2 high · 1 medium · 0.5 low', 'green'], ['C', 'Confiance|Confidence', '100 % des preuves · 80 % des indices · 50 % une intuition|100% proof · 80% some evidence · 50% a hunch', 'purple'], ['E', 'Effort|Effort', 'Semaines de travail, toute l’équipe|Weeks of work for the whole team', 'orange']];
      terms.forEach(([letter, title, text, hue], index) => {
        const x = index * 484, w = 452;
        b.band(x, 0, 96, 150, letter, hue, { size: 56 });
        b.box(x + 104, 0, w - 104, 56, title, hue, { size: 24, bold: true });
        b.box(x + 104, 62, w - 104, 88, text, hue, { size: 18 });
      });
      const rows = [['Suivi de la demande par SMS|Request tracking by text message', '4 000|4,000', '2', '80 %|80%', '4', '1 600|1,600'], ['Formulaire en deux étapes|Two-step form', '6 000|6,000', '1', '80 %|80%', '6', '800'], ['Traduction du site|Translated website', '900', '3', '50 %|50%', '5', '270'], ...blank(4, 6)];
      b.table(0, 190, [640, 256, 256, 256, 256, 256], [60, ...rows.map(() => 72)], [['Idée|Idea', 'Portée|Reach', 'Effet|Impact', 'Confiance|Confidence', 'Effort|Effort', 'Score|Score'], ...rows], { hue: 'gray', size: 22, center: [1, 2, 3, 4, 5], firstBold: true, fills: Object.fromEntries([['1', '#a9dfb4'], ['2', '#c9edcf'], ['3', '#e4f6e6']].map(([row, fill]) => [`${row}:5`, fill])) });
      const y = 190 + 60 + 7 * 72 + 32;
      const zone = b.zone(0, y, W, 252, 'Le score ne dit pas tout|The score is not everything', 'yellow');
      ['Une obligation passe devant, quel que soit le score|A legal duty comes first, whatever the score', 'Une idée qui en débloque trois autres|One idea that unlocks three others', ''].forEach((text, index) => b.note(24 + index * 628, y + 72, text, 'yellow', { zone, w: 614, h: 156 }));
    },
  },
};
