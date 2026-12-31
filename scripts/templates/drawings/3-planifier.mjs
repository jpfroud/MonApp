import { hues } from '../kit.mjs';

const blank = (rows, columns) => Array.from({ length: rows }, () => Array(columns).fill(''));

export default {
  kanban: {
    name: ['Tableau Kanban', 'Kanban board'],
    description: ['Le travail en cours, visible de tous : chaque tâche avance de colonne en colonne.', 'Work in progress for everyone to see: each task moves from column to column.'],
    category: 'planning', also: ['agile', 'project'],
    time: 'ongoing', people: [2, 10],
    keywords: ['tâches suivi à faire en cours fait flux planificateur colonnes', 'tasks tracking to do doing done flow planner columns'],
    draw(b) {
      const names = [['À faire', 'To do'], ['En cours', 'In progress'], ['À vérifier', 'To check'], ['Fait', 'Done']];
      const notes = [
        [['Une tâche par post-it, avec un verbe', 'One task per note, starting with a verb'], ['La plus urgente en haut', 'Most urgent at the top'], '', '', '', ''],
        [['Ajoutez le prénom de qui s’en charge', 'Add the name of who is on it'], ['Trois tâches au plus à la fois', 'No more than three tasks at once'], ''],
        [['Relu par une autre personne', 'Checked by someone else'], ''],
        [['Terminé : plus rien à faire dessus', 'Done: nothing left to do']],
      ];
      const plan = b.planner(0, 0, ['Le travail de l’équipe', 'The team’s work'], names, notes, 660, ['yellow', 'blue', 'orange', 'green']);
      const at = b.objects.indexOf(plan);
      b.header(plan.w, ['Tableau Kanban', 'Kanban board'], ['Glissez une tâche dans la colonne suivante dès qu’elle avance : elle s’y range et prend son étiquette. Finissez avant de commencer.', 'Drag a task to the next column as it moves forward: it lines up there and takes its tag. Finish before you start.']);
      b.objects.splice(at, 0, ...b.objects.splice(-2));
    },
  },
  'feuille-de-route': {
    name: ['Feuille de route', 'Roadmap'],
    description: ['Ce qui se fait maintenant, ensuite et plus tard, pour chaque grand chantier.', 'What happens now, next and later for each main workstream.'],
    category: 'strategy', also: ['planning', 'project', 'agile'],
    time: 90, people: [3, 10],
    keywords: ['roadmap maintenant ensuite plus tard chantiers trajectoire programme', 'roadmap now next later workstreams program'],
    draw(b) {
      const W = 1960;
      b.header(W, ['Feuille de route', 'Roadmap'], ['Plus on s’éloigne, moins on détaille. Relisez-la chaque mois et déplacez les post-it.', 'The further ahead, the less detail. Review it every month and move the notes.']);
      const heads = [[['Maintenant', 'Now'], 'green', ['Décidé, en cours', 'Decided, under way']], [['Ensuite', 'Next'], 'blue', ['Prêt à être lancé', 'Ready to launch']], [['Plus tard', 'Later'], 'purple', ['À confirmer', 'To be confirmed']]];
      const lanes = [['Pour les usagers', 'For the public'], ['Pour les équipes', 'For our teams'], ['Outils et données', 'Tools and data']];
      const cell = 552, lane = 268;
      heads.forEach(([title, hue, hint], index) => {
        const x = 220 + index * (cell + 28);
        b.shape(x, 0, cell, 88, title, { shape: 'block-arrow', figure: 'arrow-tag', fill: hues[hue].line, color: '#ffffff', size: 28, bold: true });
        b.text(x, 96, cell, hint, { size: 20, color: hues[hue].ink, align: 'center' });
      });
      lanes.forEach((name, row) => {
        const y = 144 + row * (lane + 24);
        const zone = b.zone(0, y, W, lane, name, 'gray');
        heads.forEach(([, hue], column) => b.notes(zone, 220 + column * (cell + 28) + (column ? 96 : 12), y + 72, column ? ['', ''] : [row ? '' : ['Un résultat attendu', 'An expected result'], '', ''], hue, 3, column ? 192 : 180));
      });
      b.table(0, 144 + 3 * (lane + 24) + 16, [980, 980], [56, 120], [[['Ce qui pourrait tout décaler', 'What could shift everything'], ['Ce que nous avons choisi de ne pas faire', 'What we chose not to do']], ['', '']], { hue: 'gray', size: 20 });
    },
  },
  'planning-projet': {
    name: ['Planning de projet', 'Project timeline'],
    description: ['Douze semaines d’un coup d’œil : les étapes, qui les mène et les jalons à tenir.', 'Twelve weeks at a glance: stages, who leads them and milestones to meet.'],
    category: 'planning', also: ['project'],
    time: 60, people: [2, 8],
    keywords: ['gantt calendrier jalons étapes semaines échéancier rétroplanning', 'gantt calendar milestones stages weeks schedule'],
    draw(b) {
      const first = 300, step = 124, row = 84, top = 64;
      const W = first + 12 * step + 40;
      b.header(W, ['Planning de projet', 'Project timeline'], ['Étirez une barre pour changer sa durée, glissez-la pour la décaler. Un losange marque une date à tenir.', 'Stretch a bar to change its length, drag it to shift it. A diamond marks a date to meet.']);
      const zone = b.zone(0, 0, W, 60 + top + 7 * row + 24, ['Semaine après semaine', 'Week by week'], 'gray');
      const y = 68;
      const tasks = [['Cadrer le besoin', 'Define the need'], ['Consulter les usagers', 'Consult the public'], ['Concevoir', 'Design'], ['Réaliser', 'Build'], ['Essayer avec un service', 'Try with one department'], ['Former et informer', 'Train and inform'], ['Ouvrir à tous', 'Open to everyone']];
      b.table(20, y, [first, ...Array(12).fill(step)], [top, ...Array(7).fill(row)].slice(0, 8), [[['Étape', 'Stage'], ...Array.from({ length: 12 }, (_, index) => [`Sem. ${index + 1}`, `Wk ${index + 1}`])], ...tasks.map(task => [task, ...Array(12).fill('')])], { hue: 'gray', size: 20, center: Array.from({ length: 12 }, (_, index) => index + 1), zone, firstBold: true });
      const bars = [[0, 2, 'blue', ['Qui ?', 'Who?']], [1, 3, 'blue', ''], [3, 3, 'purple', ''], [5, 4, 'purple', ''], [8, 2, 'orange', ''], [8, 3, 'orange', ''], [11, 1, 'green', '']];
      bars.forEach(([from, length, hue, text], index) => b.shape(20 + first + from * step + 8, y + top + index * row + 18, length * step - 16, row - 36, text, { fill: hues[hue].line, color: '#ffffff', size: 18, bold: true, zone }));
      const marks = [[2, 0], [8, 3], [11, 6]];
      for (const [week, index] of marks) b.shape(20 + first + week * step + (index === 6 ? -52 : 6), y + top + index * row + 20, 44, 44, '', { shape: 'diamond', fill: '#c2255c', stroke: '#ffffff', zone });
      const below = zone.h + 32;
      const lower = [[['Jalons', 'Milestones'], 'pink', ['Une date et ce qui doit être prêt', 'A date and what must be ready']], [['Dépendances', 'Dependencies'], 'orange', ['Ce que nous attendons des autres', 'What we need from others']], [['Points d’attention', 'Points to watch'], 'purple', ['Congés, marché, validation', 'Leave, contracts, approvals']]];
      const w = (W - 2 * 32) / 3;
      lower.forEach(([title, hue, hint], index) => {
        const x = index * (w + 32);
        const box = b.zone(x, below, w, 268, title, hue);
        b.notes(box, x + (w - 552) / 2, below + 72, [hint, '', ''], hue);
      });
    },
  },
  'planifier-iteration': {
    name: ['Planifier une itération', 'Iteration planning'],
    description: ['Un but, le temps dont dispose l’équipe, puis les tâches qu’elle s’engage à finir.', 'One goal, the time the team has, then the tasks it commits to finishing.'],
    category: 'planning', also: ['agile'],
    time: [60, 90], people: [3, 9],
    keywords: ['sprint planification scrum backlog capacité équipe agile', 'sprint planning scrum backlog capacity team agile'],
    draw(b) {
      const W = 1960;
      b.header(W, ['Planifier une itération', 'Iteration planning'], ['Deux semaines, un seul but. Mieux vaut finir cinq tâches qu’en commencer dix.', 'Two weeks, one goal. Better to finish five tasks than to start ten.']);
      const goal = b.zone(0, 0, 560, 312, ['1. Notre but', '1. Our goal'], 'yellow');
      b.note(32, 80, ['À la fin, les usagers pourront…', 'By the end, people will be able to…'], 'yellow', { zone: goal, w: 496, h: 200 });
      b.text(0, 344, 560, ['2. Notre temps disponible', '2. Our available time'], { size: 28, bold: true });
      b.table(0, 396, [280, 140, 140], [56, ...Array(6).fill(62)], [[['Prénom', 'First name'], ['Jours', 'Days'], ['Absences', 'Leave']], ...blank(6, 3)], { hue: 'gray', size: 20, center: [1, 2] });
      const waiting = b.grid(620, 0, 3, ['3. Les tâches possibles', '3. Possible tasks'], 'blue', [['La plus utile d’abord', 'Most useful first'], ['Assez petite pour finir en deux jours', 'Small enough to finish in two days'], '', '', '', '', '', '', '', '', '', '']);
      const chosen = b.grid(1368, 0, 3, ['4. Ce que nous finirons', '4. What we will finish'], 'green', [['Glissez ici ce qui tient dans le temps', 'Drag what fits in the time available'], '', '', '', '', '', '', '', '', '', '', '']);
      const arrow = b.shape(1228, 380, 124, 84, '', { shape: 'block-arrow', fill: hues.green.line });
      b.table(0, Math.max(waiting.bottom, chosen.bottom) + 32, [980, 980], [56, 110], [[['À éclaircir avant de commencer', 'To clarify before starting'], ['Une tâche est finie quand…', 'A task is done when…']], ['', ['Elle est relue, essayée et connue de l’équipe', 'It is reviewed, tried out and known to the team']]], { hue: 'gray', size: 20 });
      return arrow;
    },
  },
  raci: {
    name: ['Qui fait quoi (RACI)', 'Who does what (RACI)'],
    description: ['Pour chaque activité : qui la réalise, qui en répond, qui est consulté et qui est informé.', 'For each activity: who does it, who answers for it, who is consulted and who is informed.'],
    category: 'planning', also: ['project'],
    time: 45, people: [3, 8],
    keywords: ['raci responsabilités rôles matrice répartition réalise approuve consulté informé', 'raci responsibilities roles matrix accountable consulted informed'],
    draw(b) {
      const W = 1800;
      b.header(W, ['Qui fait quoi', 'Who does what'], ['Une lettre par case. Un seul A par ligne : une activité a une seule personne qui en répond.', 'One letter per cell. Only one A per row: each activity has a single person who answers for it.']);
      const letters = [['R', 'blue', ['Réalise le travail', 'Does the work (responsible)']], ['A', 'pink', ['En répond et valide', 'Answers for it (accountable)']], ['C', 'orange', ['Est consulté avant', 'Is consulted beforehand']], ['I', 'green', ['Est informé après', 'Is informed afterwards']]];
      letters.forEach(([letter, hue, text], index) => {
        const x = index * 456;
        b.shape(x, 0, 60, 60, letter, { fill: hues[hue].note, stroke: hues[hue].line, color: hues[hue].ink, size: 28, bold: true });
        b.text(x + 76, 16, 356, text, { size: 20 });
      });
      const rows = [[['Définir le besoin', 'Define the need'], 'C', 'A', 'R', 'C', 'I'], [['Choisir la solution', 'Choose the solution'], 'A', 'R', 'C', 'C', 'I'], [['Préparer le budget', 'Prepare the budget'], 'A', 'R', '', 'C', ''], [['Mettre en service', 'Go live'], 'I', 'A', 'C', 'R', 'I'], ...blank(4, 6)];
      const colors = { R: 'blue', A: 'pink', C: 'orange', I: 'green' };
      const fills = Object.fromEntries(rows.flatMap((row, r) => row.flatMap((cell, c) => colors[cell] ? [[`${r + 1}:${c}`, hues[colors[cell]].note]] : [])));
      b.table(0, 100, [500, 260, 260, 260, 260, 260], [80, ...Array(8).fill(76)], [[['Activité', 'Activity'], ['Direction', 'Management'], ['Pilote du projet', 'Project lead'], ['Équipe métier', 'Business team'], ['Équipe technique', 'Technical team'], ['Service d’accueil', 'Front desk']], ...rows], { hue: 'gray', size: 22, center: [1, 2, 3, 4, 5], fills, firstBold: true });
      b.text(0, 812, W, ['Ligne sans R : personne ne fait. Ligne sans A : personne ne décide. Trop de C : tout ralentit.', 'A row without R: nobody does it. Without A: nobody decides. Too many Cs: everything slows down.'], { size: 20 });
    },
  },
  'registre-risques': {
    name: ['Registre des risques', 'Risk register'],
    description: ['Repérer ce qui pourrait gêner le projet, le classer, puis décider d’une parade.', 'Spot what could get in the way of the project, rank it, then decide on a response.'],
    category: 'planning', also: ['project', 'prioritizing'],
    time: 60, people: [3, 8],
    keywords: ['risques probabilité gravité parade criticité maîtrise', 'risks likelihood impact mitigation severity assessment'],
    draw(b) {
      const W = 2000;
      b.header(W, ['Registre des risques', 'Risk register'], ['Un post-it par risque, posé selon sa probabilité et sa gravité. Reportez à droite ceux des cases orange et rouges.', 'One note per risk, placed by likelihood and severity. Copy those in orange and red cells to the right.']);
      const zone = b.zone(0, 0, 780, 800, ['Où se situe chaque risque ?', 'Where does each risk sit?'], 'gray');
      const low = '#d7f0db', medium = '#fff0b8', high = '#ffd3a8', worst = '#f9c0c6';
      b.table(24, 72, [132, 200, 200, 200], [56, 200, 200, 200], [[['Gravité', 'Severity'], ['Peu probable', 'Unlikely'], ['Possible', 'Possible'], ['Probable', 'Likely']], [['Forte', 'High'], '', '', ''], [['Moyenne', 'Medium'], '', '', ''], [['Faible', 'Low'], '', '', '']],
        { hue: 'gray', size: 20, center: [1, 2, 3], firstBold: true, zone, fills: { '1:1': medium, '1:2': high, '1:3': worst, '2:1': low, '2:2': medium, '2:3': high, '3:1': low, '3:2': low, '3:3': medium } });
      const small = { zone, w: 132, h: 132 };
      b.note(390, 162, ['Un risque : si…, alors…', 'A risk: if…, then…'], 'gray', small);
      b.note(190, 362, '', 'gray', small);
      b.note(590, 362, '', 'gray', small);
      b.text(24, 740, 732, ['Relisez cette carte à chaque comité.', 'Review this map at every steering meeting.'], { size: 18, zone });
      const examples = [[['Retard d’un fournisseur', 'Late supplier'], ['Forte', 'High'], ['Fixer un point toutes les deux semaines', 'Set a check-in every two weeks'], '', ['Ouvert', 'Open']], [['Absence d’une personne clé', 'A key person is away'], ['Moyenne', 'Medium'], ['Former un second', 'Train a backup'], '', ['Ouvert', 'Open']]];
      b.table(820, 0, [360, 150, 390, 160, 120], [60, ...Array(8).fill(92.5)], [[['Risque', 'Risk'], ['Gravité', 'Severity'], ['Notre parade', 'Our response'], ['Suivi par', 'Owner'], ['État', 'Status']], ...examples, ...blank(6, 5)], { hue: 'gray', size: 20 });
    },
  },
  'processus-couloirs': {
    name: ['Processus par couloirs', 'Swimlane process'],
    description: ['Qui fait quoi, dans quel ordre, du dépôt d’une demande à la réponse.', 'Who does what, in what order, from the request to the reply.'],
    category: 'planning', also: ['services', 'project'],
    time: [60, 90], people: [3, 8],
    keywords: ['couloirs logigramme procédure étapes flux circuit démarche bpmn schéma', 'swimlane flowchart procedure steps workflow bpmn diagram'],
    draw(b) {
      const W = 1960, lane = 250;
      b.header(W, ['Processus par couloirs', 'Swimlane process'], ['Un couloir par acteur, une action par case. Décrivez ce qui se passe vraiment, puis cherchez les attentes et les allers-retours.', 'One lane per actor, one action per box. Describe what really happens, then look for delays and back-and-forth.']);
      const lanes = [[['Usager', 'Applicant'], 'blue'], [['Accueil', 'Front desk'], 'orange'], [['Service instructeur', 'Case team'], 'purple']].map(([name, hue], index) => b.zone(0, index * (lane + 12), W, lane, name, hue));
      const at = (index, x, w, text, options = {}) => b.shape(x, index * (lane + 12) + 96, w, 100, text, { stroke: hues[['blue', 'orange', 'purple'][index]].line, zone: lanes[index], ...options });
      const start = at(0, 40, 170, ['Début', 'Start'], { shape: 'ellipse', fill: hues.blue.note });
      const apply = at(0, 270, 210, ['Dépose sa demande', 'Submits a request']);
      const check = at(1, 270, 210, ['Vérifie les pièces', 'Checks the documents']);
      const complete = b.shape(540, lane + 12 + 56, 270, 180, ['Complet ?', 'Complete?'], { shape: 'diamond', size: 18, stroke: hues.orange.line, zone: lanes[1] });
      const add = at(0, 555, 240, ['Envoie les pièces manquantes', 'Sends missing documents']);
      const study = at(2, 880, 210, ['Étudie le dossier', 'Reviews the case']);
      const decide = at(2, 1180, 210, ['Prend la décision', 'Makes the decision']);
      const notify = at(1, 1480, 210, ['Prépare la réponse', 'Prepares the reply']);
      const receive = at(0, 1480, 210, ['Reçoit la réponse', 'Receives the reply']);
      const end = at(0, 1760, 170, ['Fin', 'End'], { shape: 'ellipse', fill: hues.blue.note });
      b.link(start, apply); b.link(apply, check); b.link(check, complete);
      b.link(complete, add, { text: ['Non', 'No'] });
      b.link(add, apply, { pattern: 'dashed' });
      b.link(complete, study, { text: ['Oui', 'Yes'] });
      b.link(study, decide); b.link(decide, notify); b.link(notify, receive); b.link(receive, end);
      const y = 3 * (lane + 12) + 20;
      const ideas = b.zone(0, y, W, 268, ['Ce que nous pourrions simplifier', 'What we could simplify'], 'green');
      b.notes(ideas, 32, y + 72, [['Une attente trop longue', 'A wait that is too long'], ['Une étape en double', 'A duplicated step'], ['Une pièce déjà connue', 'A document we already have'], '', '', '', '', '', ''], 'green');
    },
  },
};
