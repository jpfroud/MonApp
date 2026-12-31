import { blank, hues, ink, strong } from '../kit.mjs';

export default {
  'fiche-projet': {
    name: 'Fiche de lancement d’un projet|Project charter',
    description: 'Se mettre d’accord sur une page avant de commencer : le but, les limites, l’équipe, le budget et les risques.|Agree on one page before you start: the aim, the limits, the team, the budget and the risks.',
    category: 'planning', also: ['project', 'meetings'],
    time: [60, 90], people: [3, 10],
    keywords: 'charte projet lettre de mission cadrage lancement kick-off périmètre|charter kickoff scope mandate objectives one-pager sponsor',
    draw(b) {
      const W = 1920;
      b.header(W, 'Fiche de lancement d’un projet|Project charter', 'Remplissez-la avec la personne qui commande le projet. Ce qui reste flou ici coûtera cher plus tard.|Fill it in with the person sponsoring the project. Whatever stays vague here will be expensive later.');
      b.band(0, 0, 340, 110, 'Le but|The aim', 'blue', { size: 28 });
      b.shape(360, 0, W - 360, 110, 'Ouvrir une maison des associations dans l’ancienne école avant la fin de l’année|Open a community center in the old school before the end of the year', { stroke: hues.blue.line, strokeWidth: 3, size: 26, bold: true });
      const pair = [['Dans le projet|In scope', 'green', ['Trois salles à réserver|Three rooms to book', 'Un accueil le samedi|A front desk on Saturdays', '', '']], ['Hors du projet|Out of scope', 'pink', ['La cour et le parking|The yard and parking lot', '', '', '']]];
      pair.forEach(([title, hue, notes], index) => { const x = index * 976, zone = b.zone(x, 142, 944, 252, title, hue); b.notes(zone, x + 24, 214, notes, hue, 4, 232); });
      b.table(0, 426, [470, 470], [56, 68, 68, 68, 68], [['Rôle|Role', 'Qui|Who'], ['Commande le projet et tranche|Sponsors and decides', ''], ['Pilote au quotidien|Runs it day to day', ''], ['Réalise|Delivers', ''], ['Donne son avis|Gives advice', '']], { hue: 'blue', size: 20, firstBold: true });
      b.table(976, 426, [600, 344], [56, 68, 68, 68, 68], [['Étape clé|Key milestone', 'Date|Date'], ['Plans validés|Plans approved', '15 mars|March 15'], ['Travaux finis|Building work done', '30 septembre|September 30'], ['Ouverture|Opening', '1er décembre|December 1'], ['', '']], { hue: 'purple', size: 20, firstBold: true });
      const facts = [['Budget|Budget', 'orange', '80 000 €, dont 10 % de marge|$80,000, including a 10% margin'], ['C’est réussi si…|It is a success if…', 'green', '20 associations inscrites en six mois|20 groups signed up within six months'], ['Ce qui peut mal tourner|What could go wrong', 'pink', 'De l’amiante dans les plafonds|Asbestos in the ceilings']];
      facts.forEach(([title, hue, hint], index) => { const w = 618, x = index * 651, zone = b.zone(x, 786, w, 260, title, hue); b.note(x + 24, 858, hint, hue, { zone, w: 277, h: 178 }); b.note(x + 317, 858, '', hue, { zone, w: 277, h: 178 }); });
      b.shape(0, 1078, W, 76, 'Lu et approuvé par… le…|Read and approved by… on…', { fill: '#e6edf4', size: 24, bold: true });
    },
  },
  'decoupage-projet': {
    name: 'Découpage d’un projet|Work breakdown',
    description: 'Découper un gros projet en lots, puis en tâches assez petites pour être confiées et suivies.|Break a big project into packages, then into tasks small enough to hand out and track.',
    category: 'planning', also: ['project', 'diagrams'],
    time: [45, 90], people: [2, 8],
    keywords: 'wbs lots tâches livrables arborescence structure organigramme des tâches|wbs work breakdown structure deliverables tasks packages tree',
    draw(b) {
      const W = 2000;
      b.header(W, 'Découpage d’un projet|Work breakdown', 'Découpez par résultat, pas par service. Une tâche est assez petite quand une seule personne peut la finir en une semaine.|Break it down by result, not by department. A task is small enough when one person can finish it within a week.');
      const root = b.node(300, 0, 1400, 'Organiser la fête du quartier|Run the street party', undefined, { h: 100, fill: ink, stroke: ink, size: 30, bold: true });
      root.textColor = '#ffffff';
      const packages = [['1. Lieu|1. Place', ['Demander l’autorisation|Request the permit', 'Prévoir l’électricité|Arrange power', 'Louer les tables|Rent the tables', '']], ['2. Repas|2. Food', ['Trouver cinq cuisiniers|Find five cooks', 'Faire les courses|Do the shopping', 'Prévoir l’eau|Provide water', '']], ['3. Animation|3. Entertainment', ['Inviter la fanfare|Invite the brass band', 'Préparer les jeux|Prepare the games', '', '']], ['4. Annonce|4. Publicity', ['Dessiner l’affiche|Design the poster', 'Distribuer les tracts|Hand out flyers', '', '']], ['5. Sécurité|5. Safety', ['Poste de secours|First-aid post', 'Plan d’évacuation|Evacuation plan', '', '']]];
      packages.forEach(([title, tasks], index) => {
        const x = index * 404;
        const head = b.node(x, 210, 384, title, root, { h: 80, size: 24, bold: true });
        const zone = b.zone(x, 340, 384, 660, 'Tâches|Tasks', ['blue', 'orange', 'purple', 'teal', 'pink'][index]);
        tasks.forEach((text, rank) => b.note(x + 24, 412 + rank * 144, text, ['blue', 'orange', 'purple', 'teal', 'pink'][index], { zone, w: 336, h: 130 }));
        return head;
      });
      b.colorBranches();
      b.table(0, 1032, [800, 400, 400, 400], [56, 70, 70], [['La tâche qui bloque les autres|The task that blocks the others', 'Qui|Who', 'À finir avant le|Finish by', 'Débloque|Unblocks'], ['L’autorisation de la mairie|The permit from city hall', '', '', 'Tout le lot 1 et l’affiche|All of package 1, and the poster'], ['', '', '', '']], { hue: 'gray', size: 20 });
    },
  },
  'pre-mortem': {
    name: 'Pré-mortem|Pre-mortem',
    description: 'Imaginer que le projet a échoué et raconter pourquoi, pendant qu’il est encore temps de l’éviter.|Imagine the project has failed and explain why, while there is still time to prevent it.',
    category: 'planning', also: ['project', 'solving', 'prioritizing'],
    time: [45, 60], people: [4, 12],
    keywords: 'premortem risques échec anticiper prévention projet scénario catastrophe|risks failure anticipate prevention prospective hindsight project',
    draw(b) {
      const W = 1880;
      b.header(W, 'Pré-mortem|Pre-mortem', 'Tout le monde a le droit de tout dire, surtout ce que l’on tait d’habitude. Écrivez au passé : « c’est arrivé parce que… ».|Everyone can say anything, especially what usually goes unsaid. Write in the past tense: “it happened because…”.');
      b.shape(0, 0, W, 130, 'Nous sommes dans un an. Le projet est un échec complet. Que s’est-il passé ?|It is one year from now. The project is a complete failure. What happened?', { fill: ink, color: '#ffffff', size: 32, bold: true });
      const causes = b.grid(0, 162, 5, 'C’est arrivé parce que…|It happened because…', 'pink', ['Personne n’osait dire que l’on était en retard|Nobody dared say we were late', 'Le seul expert est parti|The only expert left', 'On a oublié de former l’accueil|We forgot to train the front desk', '', '', '', '', '', '', '', '', '', '', '', '']);
      const rank = b.zone(1008, 162, W - 1008, causes.bottom - 162, 'Le plus probable et le plus grave|The likeliest and most serious', 'orange');
      ['1', '2', '3'].forEach((number, index) => { b.badge(1032, 162 + 128 + index * 178, number, 'orange', rank); b.note(1096, 162 + 76 + index * 178, index ? '' : 'Personne ne disait les retards|Delays were not reported', 'orange', { zone: rank, w: W - 1120, h: 160 }); });
      const y = causes.bottom + 32;
      b.table(0, y, [560, 640, 320, 360], [56, 76, 76, 76], [['Pour l’éviter, dès maintenant|To prevent it, starting now', 'Le signe qui nous alertera|The warning sign to watch for', 'Qui surveille|Who watches', 'Prochaine vérification|Next check'], ['Un point « mauvaises nouvelles » par semaine|A weekly “bad news” check-in', 'Trois semaines sans aucun problème signalé|Three weeks with no problem reported', '', ''], ...blank(2, 4)], { hue: 'green', size: 20 });
    },
  },
  'etat-avancement': {
    name: 'État d’avancement|Project status report',
    description: 'Une page que l’on lit en deux minutes : où en est le projet, ce qui a changé et ce que l’on demande.|One page you can read in two minutes: where the project stands, what has changed and what you need.',
    category: 'planning', also: ['project', 'meetings'],
    time: [15, 30], people: [1, 4],
    keywords: 'reporting comité de pilotage point projet météo indicateurs suivi flash|reporting steering committee update traffic light dashboard weekly',
    draw(b) {
      const W = 1920;
      b.header(W, 'État d’avancement|Project status report', 'Commencez par la mauvaise nouvelle s’il y en a une. Un comité pardonne un retard annoncé, jamais un retard découvert.|Start with the bad news, if there is any. A committee forgives an announced delay, never a discovered one.');
      const lights = [['Délai|Schedule', 'Deux semaines de retard|Two weeks behind', 'orange', 'À surveiller|Watch'], ['Budget|Budget', '62 % dépensés, comme prévu|62% spent, as planned', 'green', 'Tout va bien|On track'], ['Qualité|Quality', 'Essais réussis à 9 sur 10|9 out of 10 tests passed', 'green', 'Tout va bien|On track'], ['Équipe|Team', 'Un poste vacant depuis mars|One position open since March', 'pink', 'Il faut agir|Act now']];
      lights.forEach(([title, text, hue, verdict], index) => {
        const x = index * 488, w = 456, zone = b.zone(x, 0, w, 250, title, hue);
        b.shape(x + 24, 80, 72, 72, '', { shape: 'ellipse', fill: strong(hue), zone });
        b.text(x + 116, 100, w - 140, verdict, { size: 26, bold: true, color: hues[hue].ink, zone });
        b.text(x + 24, 176, w - 48, text, { size: 20, color: hues[hue].ink, zone });
      });
      const progress = b.zone(0, 282, W, 230, 'Le chemin parcouru|How far we have come', 'blue');
      const marks = ['Cadrage|Scoping', 'Conception|Design', 'Réalisation|Build', 'Essais|Testing', 'Ouverture|Launch'];
      b.shape(32, 372, W - 64, 24, '', { fill: hues.blue.note, zone: progress }); b.shape(32, 372, 1100, 24, '', { fill: hues.blue.line, zone: progress });
      marks.forEach((text, index) => { const x = 180 + index * 390; b.shape(x - 26, 358, 52, 52, index < 2 ? '✓' : '', { shape: 'ellipse', fill: index < 3 ? hues.blue.line : '#ffffff', stroke: hues.blue.line, strokeWidth: 4, color: '#ffffff', size: 20, bold: true, zone: progress, layer: 2 }); b.text(x - 130, 428, 260, text, { size: 22, bold: true, align: 'center', color: hues.blue.ink, zone: progress }); });
      const made = [['Fait depuis le dernier point|Done since last time', 'green', ['Formulaire essayé par 20 personnes|Form tried by 20 people', '', '', '', '', '']], ['Prévu d’ici le prochain|Planned for next time', 'blue', ['Corriger l’envoi des photos|Fix photo uploads', '', '', '', '', '']], ['Ce qui nous inquiète|What worries us', 'pink', ['Personne pour l’accueil en mai|Nobody for the front desk in May', '', '', '', '', '']]].map(([title, hue, notes], index) => b.grid(index * 664, 544, 3, title, hue, notes));
      b.table(0, made[0].bottom + 32, [1120, 400, 400], [56, 72, 72], [['Ce que nous vous demandons de décider|What we need you to decide', 'Avant le|Before', 'Sinon…|Otherwise…'], ['Pourvoir le poste vacant ou retirer la version mobile|Fill the open position, or drop the mobile version', '15 mai|May 15', 'Ouverture repoussée d’un mois|Launch slips by a month'], ['', '', '']], { hue: 'purple', size: 20 });
    },
  },
  'plan-communication': {
    name: 'Plan de communication|Communication plan',
    description: 'Qui doit savoir quoi, quand et par quel moyen, pour que personne n’apprenne la nouvelle dans le couloir.|Who needs to know what, when and how, so nobody hears the news in the hallway.',
    category: 'planning', also: ['project', 'strategy'],
    time: [45, 60], people: [2, 6],
    keywords: 'messages publics canaux calendrier annonce changement information|messages audiences channels calendar announcement change stakeholders',
    draw(b) {
      const W = 1960;
      b.header(W, 'Plan de communication|Communication plan', 'Pour chaque public, demandez-vous : qu’est-ce que cela change pour lui, et de qui veut-il l’apprendre ?|For each audience, ask yourself: what does it change for them, and who do they want to hear it from?');
      b.band(0, 0, 420, 100, 'Le message en une phrase|The message in one sentence', 'purple', { size: 22 });
      b.shape(440, 0, W - 440, 100, 'À partir de juin, une seule carte pour la piscine, la bibliothèque et le bus|From June, one single card for the pool, the library and the bus', { stroke: hues.purple.line, strokeWidth: 3, size: 26, bold: true });
      const rows = [['Les agents d’accueil|Front desk staff', 'Vous aurez les réponses avant les usagers|You will have the answers before users ask', 'Réunion, puis fiche d’une page|Meeting, then a one-page sheet', '3 semaines avant|3 weeks before', 'La direction|Management'], ['Les abonnés|Members', 'Votre carte actuelle marche jusqu’en décembre|Your current card works until December', 'Courrier et courriel|Letter and email', '2 semaines avant|2 weeks before', 'Le service|The department'], ['Tous les habitants|All residents', 'Une carte, trois services|One card, three services', 'Affiches, site, journal|Posters, website, newsletter', 'Le jour même|On the day', ''], ['Les élus|Elected officials', '', '', '', ''], ...blank(2, 5)];
      b.table(0, 132, [340, 620, 440, 280, 280], [60, ...rows.map(() => 84)], [['À qui ?|To whom?', 'Ce que cela change pour eux|What it changes for them', 'Par quel moyen ?|How?', 'Quand ?|When?', 'De la part de|From'], ...rows], { hue: 'purple', size: 20, firstBold: true });
      const y = 132 + 60 + 6 * 84 + 32;
      const line = b.zone(0, y, W, 300, 'Dans quel ordre ?|In what order?', 'gray');
      b.line(40, y + 116, W - 40, y + 116, { color: ink, width: 6, end: 'arrow', zone: line });
      ['3 semaines avant|3 weeks before', '2 semaines avant|2 weeks before', '1 semaine avant|1 week before', 'Jour J|The day', '1 mois après|1 month after'].forEach((text, index) => { const x = 60 + index * 372, hue = ['blue', 'teal', 'yellow', 'pink', 'green'][index]; b.shape(x + 125, y + 101, 30, 30, '', { shape: 'ellipse', fill: strong(hue), zone: line }); b.text(x, y + 66, 280, text, { size: 20, bold: true, align: 'center', zone: line }); b.note(x, y + 148, ['Réunir l’accueil|Brief the front desk', 'Écrire aux abonnés|Write to members', '', 'Affiches en place|Posters up', 'Demander les avis|Ask for feedback'][index], hue, { zone: line, w: 280, h: 128 }); });
    },
  },
  'plan-90-jours': {
    name: 'Plan sur 30, 60 et 90 jours|30-60-90 day plan',
    description: 'Réussir une prise de poste ou un nouveau départ : comprendre, contribuer, puis transformer.|Make a success of a new job or a fresh start: understand, contribute, then transform.',
    category: 'planning', also: ['teams', 'learning'],
    time: [30, 45], people: [1, 3],
    keywords: 'prise de poste trois mois objectifs nouveau manager feuille de route|new job three months goals new manager ramp up milestones',
    draw(b) {
      const W = 1904;
      b.header(W, 'Plan sur 30, 60 et 90 jours|30-60-90 day plan', 'Le premier mois, écoutez plus que vous ne proposez. Choisissez une seule petite victoire visible avant le soixantième jour.|In the first month, listen more than you suggest. Pick just one small, visible win before day sixty.');
      const months = [['30 jours : comprendre|30 days: understand', '30', 'blue', ['Rencontrer chaque membre de l’équipe|Meet everyone on the team', 'Lire les trois derniers bilans|Read the last three reviews'], 'Je sais expliquer à quoi sert l’équipe|I can explain what the team is for'], ['60 jours : contribuer|60 days: contribute', '60', 'orange', ['Mener un premier dossier|Lead a first case', 'Une petite victoire visible|One small, visible win'], 'On me demande mon avis|People ask for my opinion'], ['90 jours : transformer|90 days: transform', '90', 'green', ['Proposer deux améliorations|Suggest two improvements', 'Fixer les priorités de l’année|Set priorities for the year'], 'L’équipe porte le plan avec moi|The team owns the plan with me']];
      months.forEach(([title, days, hue, notes, proof], index) => {
        const x = index * 656, w = 592;
        b.shape(x, 0, w, 130, days, { shape: 'block-arrow', figure: 'arrow-tag', fill: strong(hue), color: '#ffffff', size: 60, bold: true });
        const made = b.grid(x, 154, 3, title, hue, [...notes, '', '', '', '']);
        const zone = b.zone(x, made.bottom + 24, w, 230, 'C’est réussi si…|It is a success if…', hue);
        b.shape(x + 24, made.bottom + 100, w - 48, 104, proof, { stroke: strong(hue), size: 24, bold: true, zone });
      });
      const y = 154 + 445 + 24 + 230 + 32;
      b.table(0, y, [640, 640, 624], [56, 90], [['Ce que j’attends de mon responsable|What I need from my manager', 'Qui peut m’aider|Who can help me', 'Ce que je m’interdis|What I will not do'], ['Un point chaque vendredi|A check-in every Friday', '', 'Tout changer le premier mois|Change everything in the first month']], { hue: 'gray', size: 20 });
    },
  },
  'plan-trimestre': {
    name: 'Trimestre à plusieurs équipes|Multi-team quarter plan',
    description: 'Aligner plusieurs équipes sur un trimestre et rendre visibles les travaux qui dépendent les uns des autres.|Line up several teams for a quarter and make the work that depends on others visible.',
    category: 'planning', also: ['agile', 'project'],
    time: [120, 240], people: [6, 30],
    keywords: 'dépendances planification incrément agile à l’échelle synchronisation sprints|dependencies big room planning increment scaled agile sync sprints',
    draw(b) {
      const W = 2000, left = 220, step = 350, tall = 236;
      b.header(W, 'Trimestre à plusieurs équipes|Multi-team quarter plan', 'Chaque équipe remplit sa ligne. Tirez ensuite une flèche de qui fournit vers qui attend : une flèche vers la gauche est une alerte.|Each team fills in its own row. Then draw an arrow from whoever provides to whoever is waiting: an arrow pointing left is a warning.');
      const heads = ['Sem. 1 à 3|Weeks 1–3', 'Sem. 4 à 6|Weeks 4–6', 'Sem. 7 à 9|Weeks 7–9', 'Sem. 10 à 12|Weeks 10–12'];
      heads.forEach((text, index) => b.band(left + index * step, 0, step - 14, 60, text, 'gray')); b.band(left + 4 * step, 0, W - left - 4 * step, 60, 'Notre but|Our goal', 'purple');
      const teams = [['Équipe Accueil|Front desk team', 'blue', ['Écouter 20 appels|Listen to 20 calls', 'Écrire les réponses|Write the answers', 'Former l’équipe|Train the team', ''], 'Moins d’appels répétés|Fewer repeat calls'], ['Équipe Site|Website team', 'teal', ['Page de suivi|Tracking page', 'Brancher les messages|Connect the messages', 'Essais|Testing', 'Ouverture|Launch'], 'Suivi en ligne pour tous|Online tracking for all'], ['Équipe Données|Data team', 'orange', ['Nettoyer les dossiers|Clean up the files', 'Donner l’état d’un dossier|Provide file status', '', ''], 'Un état fiable|A reliable status']];
      const notes = teams.map(([title, hue, work, goal], row) => {
        const y = 84 + row * (tall + 20), zone = b.zone(0, y, W, tall, title, hue);
        const made = work.map((text, index) => b.note(left + index * step, y + 68, text, hue, { zone, w: 240, h: 144 }));
        b.shape(left + 4 * step + 8, y + 68, W - left - 4 * step - 32, 144, goal, { stroke: strong(hue), size: 22, bold: true, zone });
        return made;
      });
      const need = { color: hues.pink.line, width: 5 };
      b.link(notes[2][1], notes[1][1], { ...need, sides: ['n', 's'] }); b.link(notes[0][1], notes[1][2], { ...need, sides: ['s', 'n'] });
      const y = 84 + 3 * (tall + 20) + 12;
      const risk = b.zone(0, y, 980, 252, 'Ce qui peut nous bloquer|What could block us', 'pink'); b.notes(risk, 24, y + 72, ['L’état des dossiers arrive trop tard|File status comes too late', '', '', '', ''], 'pink');
      b.table(1012, y, [560, 428], [56, 65, 65, 66], [['Ce dont nous avons besoin|What we need', 'De qui, et quand|From whom, and when'], ['L’état de chaque dossier|The status of every file', 'Données, semaine 5|Data, week 5'], ['Des réponses relues|Reviewed answers', 'Accueil, semaine 6|Front desk, week 6'], ['', '']], { hue: 'pink', size: 20 });
    },
  },
  'estimer-ensemble': {
    name: 'Estimer en tailles|T-shirt size estimation',
    description: 'Comparer les tâches entre elles plutôt que de compter des heures : petite, moyenne, grande ou trop grande.|Compare tasks with each other rather than counting hours: small, medium, large or too large.',
    category: 'planning', also: ['agile', 'project'],
    time: [30, 45], people: [3, 9],
    keywords: 'estimation relative taille t-shirt points effort backlog complexité|relative sizing t-shirt points effort backlog complexity poker',
    draw(b) {
      const W = 1960;
      b.header(W, 'Estimer en tailles|T-shirt size estimation', 'Placez d’abord un repère que tout le monde connaît, puis comparez. Un désaccord est une chance : quelqu’un sait une chose que les autres ignorent.|First place a reference everyone knows, then compare. A disagreement is good news: someone knows something the others do not.');
      const todo = b.grid(0, 0, 5, 'À estimer|To estimate', 'gray', ['Changer un texte du site|Change some text on the website', 'Ajouter une langue|Add a language', '', '', '', '', '', '', '', '']);
      const how = b.zone(1008, 0, W - 1008, todo.bottom, 'Comment faire|How to do it', 'yellow');
      ['Lisez la tâche à voix haute.|Read the task aloud.', 'Chacun choisit une taille, sans la dire.|Everyone picks a size, silently.', 'Montrez tous en même temps.|Reveal at the same time.', 'Le plus petit et le plus grand s’expliquent.|The smallest and the largest explain.'].forEach((text, index) => { b.badge(1032, 78 + index * 88, index + 1, 'yellow', how); b.text(1096, 86 + index * 88, W - 1120, text, { size: 22, zone: how }); });
      const y = todo.bottom + 32;
      const sizes = [['S', 'Une journée|One day', 'green', 'Repère : corriger une adresse|Reference: fix an address'], ['M', 'Deux ou trois jours|Two or three days', 'teal', 'Repère : une page de plus|Reference: one more page'], ['L', 'Une semaine|One week', 'blue', 'Repère : un formulaire court|Reference: a short form'], ['XL', 'Trop gros : à couper|Too big: split it', 'pink', 'Repère : refaire le site|Reference: rebuild the website']];
      sizes.forEach(([size, text, hue, hint], index) => {
        const x = index * 496, w = 472, tall = [110, 140, 170, 200][index];
        const zone = b.zone(x, y, w, 760, text, hue);
        b.shape(x + w / 2 - tall / 2, y + 276 - tall, tall, tall, size, { shape: 'octagon', fill: strong(hue), color: '#ffffff', size: 40, bold: true, zone });
        b.note(x + 24, y + 300, hint, hue, { zone, w: 204, h: 200 });
        for (let rank = 1; rank < 4; rank += 1) b.note(x + 24 + rank % 2 * 220, y + 300 + Math.floor(rank / 2) * 216, '', hue, { zone, w: 204, h: 200 });
      });
    },
  },
  'calendrier-mois': {
    name: 'Calendrier du mois|Monthly calendar',
    description: 'Un mois sur une page pour poser des échéances, des publications, des congés ou des gardes.|One month on one page for deadlines, posts, time off or shifts.',
    category: 'planning', also: ['project', 'product'],
    time: 'ongoing', people: [1, 12],
    keywords: 'agenda planning éditorial contenus publications semaines échéances congés|schedule planner editorial content posts weeks deadlines time off',
    draw(b) {
      const W = 1960, cell = 230, tall = 160;
      b.header(W, 'Calendrier du mois|Monthly calendar', 'Écrivez les dates du mois dans les cases, puis glissez un post-it par événement. Une couleur par sujet.|Write the dates in the cells, then drag in one note per event. One color per topic.');
      const month = b.zone(0, 0, 7 * cell + 48, 6 * tall + 136, 'Mois :|Month:', 'blue', { fill: '#ffffff' });
      const days = ['Lundi|Monday', 'Mardi|Tuesday', 'Mercredi|Wednesday', 'Jeudi|Thursday', 'Vendredi|Friday', 'Samedi|Saturday', 'Dimanche|Sunday'];
      const weekend = Object.fromEntries([1, 2, 3, 4, 5, 6].flatMap(row => [[`${row}:5`, '#f1f4f7'], [`${row}:6`, '#f1f4f7']]));
      b.table(24, 64, Array(7).fill(cell), [48, ...Array(6).fill(tall)], [days, ...blank(6, 7)], { hue: 'blue', size: 20, center: [0, 1, 2, 3, 4, 5, 6], fills: weekend, zone: month });
      const put = (row, column, text, hue) => b.note(24 + column * cell + 14, 112 + row * tall + 46, text, hue, { zone: month, w: cell - 28, h: tall - 60 });
      put(0, 1, 'Lettre aux abonnés|Newsletter', 'purple'); put(1, 3, 'Réunion publique|Public meeting', 'orange'); put(2, 0, 'Absence de Lina|Lina away', 'gray'); put(3, 4, 'Remise du dossier|File due', 'pink');
      const x = 7 * cell + 80, w = W - x;
      const key = b.zone(x, 0, w, 6 * tall + 136, 'Couleurs|Colors', 'gray');
      [['Publications|Posts', 'purple'], ['Réunions|Meetings', 'orange'], ['Échéances|Deadlines', 'pink'], ['Absences|Time off', 'gray'], ['Autre|Other', 'green']].forEach(([text, hue], index) => { const top = 72 + index * 200; b.shape(x + 20, top, w - 40, 44, text, { fill: strong(hue), color: '#ffffff', size: 20, bold: true, zone: key }); b.note(x + 20, top + 52, '', hue, { zone: key, w: w - 40, h: 126 }); });
    },
  },
};
