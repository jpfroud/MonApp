import { blank, hues, ink, strong } from '../kit.mjs';

export default {
  'contrat-equipe': {
    name: 'Contrat d’équipe|Team agreement',
    description: 'Se mettre d’accord au départ : pourquoi nous sommes ensemble, qui apporte quoi, et comment nous travaillons.|Agree from the start: why you are together, who brings what, and how you work.',
    category: 'teams', also: ['agile', 'project', 'connecting'],
    time: [60, 90], people: [3, 10],
    keywords: 'charte règles de vie accords fonctionnement nouvelle équipe canevas|charter ground rules working agreement new team canvas norms',
    draw(b) {
      const W = 1920;
      b.header(W, 'Contrat d’équipe|Team agreement', 'Une règle floue ne sert à rien : « répondre dans la journée » vaut mieux que « bien communiquer ». Relisez-le dans trois mois.|A vague rule is no use: “reply the same day” beats “communicate well”. Reread it in three months.');
      b.band(0, 0, 420, 110, 'Pourquoi cette équipe ?|Why this team?', 'purple');
      b.shape(440, 0, W - 440, 110, 'Pour que chaque habitant trouve une réponse en un seul contact|So that every resident gets an answer in a single contact', { stroke: hues.purple.line, strokeWidth: 3, size: 26, bold: true });
      b.table(0, 142, [300, 420, 420], [56, ...Array(5).fill(78)], [['Prénom|First name', 'Ce que j’apporte|What I bring', 'Ce qui m’aide|What helps me'], ['Lina', 'Je connais tous les formulaires|I know every form', 'Prévenir la veille|A day’s notice'], ...blank(4, 3)], { hue: 'blue', size: 20, firstBold: true });
      const rules = b.zone(1172, 142, W - 1172, 446, 'Nos règles, en une phrase chacune|Our rules, one sentence each', 'green');
      ['Répondre dans la journée, même brièvement|Reply the same day, even briefly', 'Dire tôt que l’on est bloqué|Say early when we are stuck', ''].forEach((text, index) => { b.badge(1196, 252 + index * 122 - 6, index + 1, 'green', rules); b.note(1256, 214 + index * 122, text, 'green', { zone: rules, w: W - 1280, h: 110 }); });
      const y = 620;
      const made = [['Quand nous réunissons-nous ?|When do we meet?', 'teal', 'Le lundi matin, un quart d’heure|Monday mornings, for 15 minutes'], ['Comment décidons-nous ?|How do we decide?', 'yellow', 'Qui fait décide, après avis|Whoever does it decides, after advice'], ['Et si nous ne sommes pas d’accord ?|What if we disagree?', 'pink', 'On en parle à deux d’abord|We talk one-on-one first'], ['Que fêtons-nous ?|What do we celebrate?', 'orange', 'Chaque premier essai|Every first try']];
      made.forEach(([title, hue, hint], index) => {
        const w = 944, x = index % 2 * (w + 32), top = y + Math.floor(index / 2) * 276, zone = b.zone(x, top, w, 252, title, hue);
        b.notes(zone, x + 24, top + 72, [hint, '', '', ''], hue, 4, 232);
      });
      b.shape(0, y + 560, W, 80, 'Relu et accepté par toute l’équipe le…|Read and agreed by the whole team on…', { fill: '#e6edf4', size: 24, bold: true });
    },
  },
  'matrice-competences': {
    name: 'Matrice des compétences|Skills matrix',
    description: 'Qui sait faire quoi, où l’équipe est fragile, et qui aimerait apprendre.|Who can do what, where the team is vulnerable, and who would like to learn.',
    category: 'teams', also: ['learning', 'planning'],
    time: [30, 45], people: [3, 12],
    keywords: 'compétences savoir-faire polyvalence remplacement formation cartographie|skills capability coverage cross-training backup competency map',
    draw(b) {
      const W = 1920;
      b.header(W, 'Matrice des compétences|Skills matrix', 'Chacun remplit sa colonne, sans se juger. Une ligne avec un seul 3 ou 4 est un risque : que se passe-t-il si cette personne s’absente ?|Everyone fills in their own column, with no self-judgment. A row with a single 3 or 4 is a risk: what happens during time off?');
      const shades = { 1: '#f3f6f9', 2: '#d6ecf0', 3: '#9fd8d0', 4: '#5cbcae' };
      [['1', 'Je découvre|New to me'], ['2', 'Je fais avec de l’aide|I can with help'], ['3', 'Je fais seul|I can on my own'], ['4', 'Je peux former|I can teach it']].forEach(([level, text], index) => { b.shape(index * 480, 0, 60, 60, level, { fill: shades[level], stroke: hues.teal.line, size: 24, bold: true }); b.text(index * 480 + 76, 17, 380, text, { size: 20 }); });
      const names = ['Lina', 'Omar', 'Nora', 'Hugo', 'Maya'];
      const rows = [['Accueillir le public|Welcoming the public', '4', '3', '2', '3', '1'], ['Instruire un dossier|Processing a file', '3', '1', '4', '2', '2'], ['Tenir le budget|Managing the budget', '1', '1', '1', '4', '1'], ['Animer une réunion|Running a meeting', '2', '4', '3', '1', '3'], ['Écrire simplement|Writing in plain words', '3', '2', '3', '2', '4'], ['', '', '', '', '', ''], ['', '', '', '', '', '']];
      const cover = ['Solide|Solid', 'Correcte|Fair', 'Fragile|At risk', 'Solide|Solid', 'Solide|Solid', '', ''];
      const fills = Object.fromEntries(rows.flatMap((row, r) => [...row.slice(1).flatMap((level, c) => level ? [[`${r + 1}:${c + 1}`, shades[level]]] : []), ...(cover[r] ? [[`${r + 1}:6`, cover[r].startsWith('Fragile') ? hues.pink.note : cover[r].startsWith('Correcte') ? hues.yellow.note : hues.green.note]] : [])]));
      b.table(0, 92, [520, 230, 230, 230, 230, 230, 250], [64, ...rows.map(() => 72)], [['Savoir-faire|Skill', ...names, 'Couverture|Coverage'], ...rows.map((row, r) => [...row, cover[r]])], { hue: 'teal', size: 22, center: [1, 2, 3, 4, 5, 6], fills, firstBold: true });
      const y = 92 + 64 + 7 * 72 + 32;
      [['Ce qui nous rend fragiles|Where we are vulnerable', 'pink', 'Hugo est seul sur le budget|Hugo is alone on the budget'], ['J’aimerais apprendre|I would like to learn', 'purple', 'Maya : le budget|Maya: the budget'], ['Qui forme qui, et quand|Who trains whom, and when', 'green', 'Hugo et Maya, deux heures en mars|Hugo and Maya, two hours in March']].forEach(([title, hue, hint], index) => { const w = 618, x = index * 651, zone = b.zone(x, y, w, 252, title, hue); b.notes(zone, x + 24, y + 72, [hint, '', ''], hue, 3, 201); });
    },
  },
  organigramme: {
    name: 'Organigramme|Org chart',
    description: 'Montrer qui travaille avec qui, avec le rôle de chacun, sur un schéma qui se déplace et se complète.|Show who works with whom, and what everyone does, on a chart you can move and extend.',
    category: 'teams', also: ['diagrams', 'planning'],
    time: [15, 30], people: [1, 4],
    keywords: 'structure hiérarchie service équipe rôles schéma organisation|structure hierarchy department team roles reporting lines organization',
    draw(b) {
      const W = 1960;
      b.header(W, 'Organigramme|Org chart', 'Remplacez les fonctions par les vôtres. Pour ajouter une personne, sélectionnez sa case parente et ajoutez une branche.|Replace the roles with your own. To add someone, select the parent box and add a branch.');
      const head = b.node(790, 0, 380, 'Direction\nQui ? Pour quoi ?|Management\nWho? For what?', undefined, { h: 120, fill: ink, stroke: ink, size: 24, bold: true });
      head.textColor = '#ffffff';
      const teams = [['Accueil\nResponsable :|Front desk\nLead:', ['Guichet|Counter', 'Téléphone|Phone line']], ['Instruction\nResponsable :|Case team\nLead:', ['Familles|Families', 'Logement|Housing']], ['Numérique\nResponsable :|Digital\nLead:', ['Site|Website', 'Assistance|Support']], ['Moyens\nResponsable :|Resources\nLead:', ['Budget|Budget', 'Personnel|Staff']]];
      teams.forEach(([text, roles], index) => {
        const x = index * 500;
        const team = b.node(x + 60, 260, 340, text, head, { h: 110, size: 22, bold: true });
        roles.forEach((role, rank) => b.node(x + rank * 236, 510, 224, role, team, { h: 90, size: 20 }));
      });
      b.colorBranches();
      const y = 680;
      b.table(0, y, [490, 490, 490, 490], [56, 76, 76, 76], [['Pour une question sur…|For a question about…', 'Je m’adresse à…|I go to…', 'Et en son absence…|And when they are away…', 'Réponse attendue sous…|Reply expected within…'], ['Un congé|Time off', 'Personnel|Staff', '', '2 jours|2 days'], ['Un mot de passe perdu|A lost password', 'Assistance|Support', '', '1 heure|1 hour'], ['', '', '', '']], { hue: 'gray', size: 20 });
    },
  },
  'barometre-equipe': {
    name: 'Baromètre d’équipe|Team health check',
    description: 'Dix minutes pour noter ce qui va et ce qui coince, puis le temps d’en parler. À refaire pour voir la tendance.|Ten minutes to rate what works and what does not, then time to talk about it. Repeat it to see the trend.',
    category: 'teams', also: ['reviewing', 'agile'],
    time: [30, 45], people: [3, 12],
    keywords: 'santé moral ambiance climat sondage feux tricolores tendance|health mood climate survey traffic light trend pulse check',
    draw(b) {
      const W = 1900;
      b.header(W, 'Baromètre d’équipe|Team health check', 'Chacun glisse un point dans la case qui lui correspond, tous en même temps. Parlez d’abord des lignes où les avis se partagent.|Everyone drags a dot into the cell that fits, all at once. Talk first about the rows where opinions are split.');
      const board = b.zone(0, 0, 1400, 1010, 'Aujourd’hui, dans notre équipe|Today, in our team', 'gray');
      const topics = ['Je sais ce que l’on attend de moi|I know what is expected of me', 'Je peux dire ce qui ne va pas|I can say what is wrong', 'Nous nous entraidons|We help each other', 'La charge de travail est tenable|The workload is manageable', 'Nous apprenons de nouvelles choses|We are learning new things', 'Notre travail est utile|Our work is useful'];
      const cells = ['#f9d5d9', '#fff0b8', '#d2efd7'];
      b.table(24, 72, [440, 304, 304, 304], [60, ...topics.map(() => 138)], [['Sujet|Topic', 'Ça coince|Not good', 'Ça dépend|It depends', 'Ça va bien|Going well'], ...topics.map(topic => [topic, '', '', ''])], { hue: 'gray', size: 22, center: [1, 2, 3], firstBold: true, zone: board, fills: Object.fromEntries(topics.flatMap((_, r) => cells.map((fill, c) => [`${r + 1}:${c + 1}`, fill]))) });
      const dot = (x, y, hue = 'blue') => b.shape(x, y, 36, 36, '', { shape: 'ellipse', fill: strong(hue), zone: board });
      [[2, 0], [2, 1], [1, 2], [2, 0]].forEach(([column, place], index) => dot(464 + column * 304 + 30 + place * 60 + (index === 3 ? 160 : 0), 180, 'blue'));
      [[0, 0], [0, 1], [2, 0], [2, 1]].forEach(([column, place]) => dot(464 + column * 304 + 30 + place * 60, 318, 'blue'));
      const reserve = b.zone(1432, 0, W - 1432, 300, 'Vos points|Your dots', 'blue');
      for (let index = 0; index < 24; index += 1) b.shape(1460 + index % 8 * 52, 132 + Math.floor(index / 8) * 52, 36, 36, '', { shape: 'ellipse', fill: hues.blue.line, zone: reserve });
      b.text(1456, 64, W - 1480, 'Un point par sujet et par personne. Copiez-en s’il en manque.|One dot per topic and per person. Copy more if you run out.', { size: 20, color: hues.blue.ink, zone: reserve });
      const talk = b.zone(1432, 332, W - 1432, 678, 'On en parle|Let’s talk', 'yellow');
      ['Où sommes-nous partagés ?|Where are we split?', 'Qu’est-ce qui a changé depuis la dernière fois ?|What has changed since last time?', 'La ligne à améliorer d’abord|The row to improve first'].forEach((text, index) => b.note(1456, 404 + index * 196, text, 'yellow', { zone: talk, w: W - 1480, h: 180 }));
      b.actions(1042, W, { rows: 2, example: 'Un point de dix minutes sur la charge, chaque lundi|Ten minutes on workload every Monday' });
    },
  },
  'accueil-arrivant': {
    name: 'Accueillir un nouveau collègue|Welcoming a new colleague',
    description: 'De la veille de l’arrivée au troisième mois : ce qu’il faut préparer, rencontrer et apprendre.|From the day before arrival to the third month: what to prepare, who to meet and what to learn.',
    category: 'teams', also: ['learning', 'planning'],
    time: [30, 60], people: [1, 4],
    keywords: 'intégration arrivée onboarding parrain premier jour nouvel arrivant|onboarding first day new hire buddy orientation 90 days',
    draw(b) {
      const W = 1984;
      b.header(W, 'Bienvenue dans l’équipe !|Welcome to the team!', 'Partagez ce tableau avec la personne avant son arrivée. Elle y coche, y écrit ses questions et voit ce qui l’attend.|Share this board with the person before they arrive. They can tick things off, write questions and see what is ahead.');
      const columns = [['Avant l’arrivée|Before arrival', 'gray', ['Bureau, badge, accès|Desk, badge, access', 'Un message de bienvenue|A welcome message', 'Choisir un parrain|Choose a buddy']], ['Le premier jour|Day one', 'yellow', ['Visite et café|Tour and coffee', 'Déjeuner ensemble|Lunch together', 'Une première tâche facile|An easy first task']], ['La première semaine|Week one', 'green', ['Rencontrer cinq collègues|Meet five colleagues', 'Suivre un dossier|Shadow a case', 'Point du vendredi|Friday check-in']], ['Le premier mois|Month one', 'blue', ['Mener un dossier seul|Handle a case alone', 'Donner son regard neuf|Share a fresh view', '']], ['Le troisième mois|Month three', 'purple', ['Bilan à deux|Joint review', 'Choisir une formation|Pick a training course', '']]];
      const made = columns.map(([title, hue, notes], index) => {
        const x = index * 400, w = 384;
        b.shape(x, 0, w + 8, 80, title, { shape: 'block-arrow', figure: 'arrow-tag', fill: strong(hue), color: '#ffffff', size: 20, bold: true });
        const zone = b.zone(x, 100, w, 700, 'À faire|To do', hue);
        [...notes, ''].forEach((text, rank) => { const y = 172 + rank * 152; b.note(x + 72, y, text, hue, { zone, w: w - 92, h: 136 }); b.shape(x + 20, y + 50, 36, 36, '', { fill: '#ffffff', stroke: strong(hue), strokeWidth: 3, zone }); });
        return zone;
      });
      b.table(0, 832, [420, 420, 420], [56, 68, 68, 68], [['Qui rencontrer|Who to meet', 'Pour parler de…|To talk about…', 'Fait le|Done on'], ['Mon parrain|My buddy', 'Tout, sans hésiter|Anything at all', ''], ...blank(2, 3)], { hue: 'gray', size: 20 });
      const ask = b.zone(1292, 832, W - 1292, 260, 'Mes questions, même bêtes|My questions, even silly ones', 'pink');
      b.notes(ask, 1316, 904, ['Que veut dire ce sigle ?|What does this acronym mean?', '', ''], 'pink', 3, 238);
      return made;
    },
  },
  'niveaux-delegation': {
    name: 'Qui décide de quoi ?|Who decides what?',
    description: 'Clarifier, sujet par sujet, jusqu’où l’équipe décide seule et quand le responsable garde la main.|Clarify, topic by topic, how far the team decides alone and when the manager keeps the final say.',
    category: 'teams', also: ['prioritizing', 'agile'],
    time: [30, 45], people: [2, 10],
    keywords: 'délégation autonomie responsabilité décision manager confiance niveaux|delegation autonomy responsibility decision manager empowerment levels',
    draw(b) {
      const W = 1900;
      b.header(W, 'Qui décide de quoi ?|Who decides what?', 'Pour chaque sujet, chacun pose son repère en même temps : là où l’on est, puis là où l’on voudrait être. Les écarts sont le vrai sujet.|For each topic, everyone places a marker at the same time: where you are, then where you would like to be. The gaps are the real topic.');
      const levels = [['Le responsable décide et l’annonce|The manager decides and announces', 'pink'], ['Il demande l’avis, puis décide|The manager asks, then decides', 'orange'], ['Nous décidons ensemble|We decide together', 'yellow'], ['L’équipe décide après avis|The team decides, after advice', 'teal'], ['L’équipe décide seule|The team decides alone', 'green']];
      const topics = ['Les dates de congé|Vacation dates', 'Le choix des outils|Choice of tools', 'Un achat de moins de 500 €|A purchase under $500', 'Le recrutement|Hiring', 'L’ordre des priorités|The order of priorities', ''];
      const board = b.zone(0, 0, W, 940, 'De la consigne à l’autonomie|From instruction to autonomy', 'gray');
      b.table(24, 72, [372, 296, 296, 296, 296, 296], [120, ...topics.map(() => 118)], [['Sujet|Topic', ...levels.map(([text]) => text)], ...topics.map(topic => [topic, '', '', '', '', ''])], { hue: 'gray', size: 20, firstBold: true, center: [1, 2, 3, 4, 5], zone: board, fills: Object.fromEntries(topics.flatMap((_, r) => levels.map(([, hue], c) => [`${r + 1}:${c + 1}`, hues[hue].zone]))) });
      const mark = (row, column, want) => b.shape(396 + column * 296 + (want ? 160 : 60), 192 + row * 118 + 30, 58, 58, '', want ? { shape: 'star', fill: '#ffd23f', stroke: '#b37a00', zone: board } : { shape: 'ellipse', fill: hues.blue.line, zone: board });
      mark(0, 3); mark(0, 4, true); mark(1, 1); mark(1, 2, true); mark(2, 0); mark(2, 4, true); mark(3, 1); mark(3, 1, true);
      const key = b.zone(0, 972, 600, 236, 'Repères|Markers', 'blue');
      b.shape(24, 1048, 50, 50, '', { shape: 'ellipse', fill: hues.blue.line, zone: key }); b.text(92, 1060, 480, 'Aujourd’hui|Today', { size: 22, zone: key });
      b.shape(24, 1122, 54, 54, '', { shape: 'star', fill: '#ffd23f', stroke: '#b37a00', zone: key }); b.text(92, 1136, 480, 'Ce que nous voudrions|What we would like', { size: 22, zone: key });
      b.table(632, 972, [500, 468, 300], [56, 60, 60, 60], [['Ce que nous changeons|What we change', 'À quelles conditions|Under what conditions', 'À partir du|Starting on'], ['Les petits achats : l’équipe décide seule|Small purchases: the team decides alone', 'Un total affiché chaque mois|A total posted every month', ''], ...blank(2, 3)], { hue: 'gray', size: 20 });
    },
  },
};
