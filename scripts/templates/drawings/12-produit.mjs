import { blank, hues, ink, strong } from '../kit.mjs';

export default {
  'carte-des-recits': {
    name: 'Carte des récits utilisateur|User story map',
    description: 'Dérouler l’activité des utilisateurs de gauche à droite, puis découper les versions de haut en bas.|Lay out what users do from left to right, then slice releases from top to bottom.',
    category: 'product', also: ['agile', 'planning'],
    time: [90, 120], people: [3, 8],
    keywords: 'story mapping user stories backlog versions découpage récits mvp|story mapping backlog slices releases journey mvp epics',
    draw(b) {
      const W = 2000, step = 296, left = 200;
      b.header(W, 'Carte des récits utilisateur|User story map', 'Racontez d’abord toute l’histoire, sans rien trier. Tracez ensuite la première version : le plus petit chemin qui va jusqu’au bout.|Tell the whole story first, without sorting. Then draw the first release: the smallest path that goes all the way.');
      const steps = [['Chercher|Search', ['Voir les livres disponibles|See available books', 'Filtrer par âge|Filter by age', 'Recevoir une suggestion|Get a suggestion']], ['Choisir|Choose', ['Lire un résumé|Read a summary', 'Voir les avis|See reviews', '']], ['Réserver|Reserve', ['Réserver en un clic|Reserve in one click', 'Choisir le lieu|Choose the branch', '']], ['Retirer|Pick up', ['Être prévenu|Be notified', 'Utiliser un casier|Use a locker', '']], ['Rendre|Return', ['Savoir quand rendre|Know when to return', 'Prolonger seul|Renew on my own', '']], ['Partager|Share', ['', '', '']]];
      b.shape(0, 0, 180, 84, 'L’activité|Activity', { fill: '#e6edf4', size: 20, bold: true });
      steps.forEach(([title], index) => b.shape(left + index * step, 0, step - 8, 84, title, { shape: 'block-arrow', figure: 'arrow-tag', fill: ink, color: '#ffffff', size: 22, bold: true }));
      const slices = [['Version 1|Release 1', 'green', 0], ['Version 2|Release 2', 'blue', 1], ['Plus tard|Later', 'gray', 2]];
      for (const [title, hue, row] of slices) {
        const y = 116 + row * 292;
        const zone = b.zone(0, y, W, 276, title, hue);
        steps.forEach(([, stories], index) => {
          b.note(left + index * step, y + 72, stories[row], hue, { zone, w: 136, h: 180 });
          b.note(left + index * step + 144, y + 72, '', hue, { zone, w: 136, h: 180 });
        });
        b.text(20, y + 80, 160, ['Le plus petit chemin complet|The smallest complete path', 'Plus de confort|More comfort', 'Quand nous saurons mieux|Once we know more'][row], { size: 20, color: hues[hue].ink, zone });
      }
      b.table(0, 1000, [667, 667, 666], [56, 90], [['La version 1 est réussie si…|Release 1 is a success if…', 'Ce que nous voulons apprendre|What we want to learn', 'Ce que nous laissons de côté exprès|What we leave out on purpose'], ['100 réservations le premier mois|100 reservations in the first month', '', '']], { hue: 'gray', size: 20 });
    },
  },
  'fiche-produit': {
    name: 'Fiche produit en une page|One-page product brief',
    description: 'Le problème, le public, la solution et la mesure du succès : tout ce qu’il faut savoir avant de construire.|The problem, the audience, the solution and how success is measured: all you need to know before building.',
    category: 'product', also: ['project', 'agile'],
    time: [45, 60], people: [2, 6],
    keywords: 'prd cahier des charges besoin fonctionnalité cadrage spécification note|prd requirements feature scope specification brief problem statement',
    draw(b) {
      const W = 1900;
      b.header(W, 'Fiche produit en une page|One-page product brief', 'Restez sur le problème le plus longtemps possible. Si la page déborde, le sujet est trop gros : coupez-le en deux.|Stay with the problem as long as you can. If the page overflows, the topic is too big: cut it in two.');
      b.band(0, 0, 340, 110, 'En une phrase|In one sentence', 'purple');
      b.shape(360, 0, W - 360, 110, 'Prévenir chaque usager dès que sa demande avance, pour qu’il n’ait plus à appeler|Tell every user as soon as their request moves forward, so they no longer need to call', { stroke: hues.purple.line, strokeWidth: 3, size: 26, bold: true });
      const box = (x, y, w, h, title, hue, notes) => {
        const zone = b.zone(x, y, w, h, title, hue), each = (h - 96 - (notes.length - 1) * 16) / notes.length;
        notes.forEach((text, index) => b.note(x + 24, y + 72 + index * (each + 16), text, hue, { zone, w: w - 48, h: each }));
      };
      box(0, 142, 616, 460, 'Le problème|The problem', 'pink', ['300 appels par semaine pour « où en est mon dossier ? »|300 calls a week asking “where is my file?”', '', '']);
      box(642, 142, 616, 460, 'Pour qui|For whom', 'blue', ['Les personnes qui attendent une réponse|People waiting for an answer', 'L’équipe de l’accueil|The front desk team', '']);
      box(1284, 142, 616, 460, 'Notre solution|Our solution', 'green', ['Un message à chaque étape|A message at every step', 'Une page de suivi sans mot de passe|A tracking page with no password', '']);
      b.table(0, 634, [640, 310, 310], [56, 72, 72, 72], [['Le succès se mesure à…|Success is measured by…', 'Aujourd’hui|Today', 'Dans trois mois|In three months'], ['Appels de suivi par semaine|Follow-up calls per week', '300', '100'], ['Usagers qui ouvrent le message|Users who open the message', '', ''], ['', '', '']], { hue: 'purple', size: 20, center: [1, 2] });
      const out = b.zone(1284, 634, 616, 272, 'Hors sujet pour l’instant|Out of scope for now', 'gray');
      b.note(1308, 706, 'Une application mobile|A mobile app', 'gray', { zone: out, w: 276, h: 176 }); b.note(1600, 706, '', 'gray', { zone: out, w: 276, h: 176 });
      b.table(0, 938, [950, 950], [56, 72, 72], [['Questions ouvertes, et qui y répond|Open questions, and who answers them', 'Risques, et comment les réduire|Risks, and how to reduce them'], ['Le message part-il aussi par courrier ?|Does the message also go out by mail?', 'Trop de messages : regrouper par jour|Too many messages: group them by day'], ['', '']], { hue: 'gray', size: 20 });
    },
  },
  'arbre-opportunites': {
    name: 'Arbre des opportunités|Opportunity tree',
    description: 'Relier un résultat visé aux besoins repérés, puis aux solutions et aux essais qui les mettent à l’épreuve.|Connect a target outcome to the needs you found, then to solutions and the experiments that test them.',
    category: 'product', also: ['research', 'strategy', 'diagrams'],
    time: [60, 90], people: [2, 6],
    keywords: 'découverte produit besoins solutions expériences résultat arborescence|product discovery opportunity solution needs experiments outcome tree',
    draw(b) {
      const W = 1960;
      b.header(W, 'Arbre des opportunités|Opportunity tree', 'Une opportunité est un besoin entendu chez un usager, jamais une fonction déguisée. Comparez toujours plusieurs solutions.|An opportunity is a need you heard from a user, never a feature in disguise. Always compare several solutions.');
      const label = (y, h, text, hue) => b.band(0, y, 200, h, text, hue, { size: 20 });
      label(0, 100, 'Résultat|Outcome', 'gray'); label(210, 130, 'Besoins|Needs', 'blue'); label(460, 130, 'Solutions|Solutions', 'green'); label(710, 130, 'Essais|Experiments', 'orange');
      const at = (x, y, w, h, text, hue, more) => b.box(x, y, w, h, text, hue, { size: 20, ...more });
      const root = b.shape(760, 0, 680, 100, 'Deux fois plus de dossiers complets du premier coup|Twice as many files complete the first time', { fill: ink, color: '#ffffff', size: 24, bold: true });
      const needs = [['« Je ne sais pas quel papier fournir »|“I don’t know which document to send”', 250], ['« Je ne peux pas scanner »|“I can’t scan things”', 850], ['Un besoin à écouter|A need to listen for', 1410]].map(([text, x]) => at(x, 210, 550, 130, text, 'blue', { bold: true }));
      const solutions = [['Une liste selon la situation|A list based on the situation', 250, 0], ['Des exemples en photo|Photo examples', 530, 0], ['Photo avec le téléphone|Photo with the phone', 850, 1], ['Aide à l’accueil|Help at the front desk', 1130, 1], ['', 1410, 2], ['', 1690, 2]].map(([text, x, need]) => { const made = at(x, 460, 270, 130, text, 'green'); b.link(needs[need], made, { color: hues.gray.line, sides: ['s', 'n'] }); return made; });
      needs.forEach(need => b.link(root, need, { color: hues.gray.line, sides: ['s', 'n'] }));
      [['Une page papier, cinq usagers|A paper page, five users', 0], ['Trois photos affichées|Three photos on the wall', 1], ['Un essai avec dix téléphones|A trial with ten phones', 2], ['Une matinée d’aide|A morning of help', 3], ['', 4], ['', 5]].forEach(([text, from]) => b.link(solutions[from], at([250, 530, 850, 1130, 1410, 1690][from], 710, 270, 130, text, 'orange'), { color: hues.gray.line, sides: ['s', 'n'] }));
      b.table(0, 880, [760, 700, 500], [56, 72, 72], [['L’essai que nous lançons cette semaine|The experiment we run this week', 'Ce qui nous ferait abandonner la solution|What would make us drop the solution', 'Qui s’en occupe|Who is on it'], ['', '', ''], ['', '', '']], { hue: 'gray', size: 20 });
    },
  },
  'offre-et-attentes': {
    name: 'Notre offre face aux attentes|Our offer against expectations',
    description: 'Mettre face à face ce que vivent les gens et ce que vous proposez, pour voir ce qui répond et ce qui manque.|Set what people go through against what you offer, to see what fits and what is missing.',
    category: 'product', also: ['research', 'strategy'],
    time: [45, 60], people: [2, 6],
    keywords: 'proposition de valeur bénéfices besoins irritants adéquation client|value proposition benefits needs pain points fit customer',
    draw(b) {
      const W = 1960;
      b.header(W, 'Notre offre face aux attentes|Our offer against expectations', 'Remplissez toute la colonne de gauche avant de toucher à celle de droite. Une ligne vide à droite est une découverte.|Fill in the whole left column before touching the right one. An empty line on the right is a discovery.');
      b.band(0, 0, 860, 72, 'Ce que vivent les gens|What people go through', 'blue', { size: 28 });
      b.band(1100, 0, 860, 72, 'Ce que nous proposons|What we offer', 'green', { size: 28 });
      const rows = [['Ce qu’ils essaient de faire|What they are trying to do', 'Ce que nous faisons pour eux|What we do for them', 'blue', ['Inscrire un enfant à la cantine|Sign a child up for school meals', ''], ['Une inscription en ligne|Online sign-up', ''], 'Répond|Fits', 'green'], ['Ce qui les agace ou les inquiète|What annoys or worries them', 'Comment nous l’évitons|How we prevent it', 'pink', ['Perdre une demi-journée|Losing half a day', 'Ne pas savoir si c’est accepté|Not knowing if it is accepted'], ['Ouvert à toute heure|Open at any time', ''], 'En partie|Partly', 'orange'], ['Ce qui leur ferait plaisir|What would delight them', 'Le petit plus que nous offrons|The extra touch we offer', 'yellow', ['Que ce soit fait pour toute l’année|Being done for the whole year', ''], ['', ''], 'Absent|Missing', 'pink']];
      rows.forEach(([left, right, hue, needs, answers, verdict, tone], index) => {
        const y = 104 + index * 312;
        const from = b.zone(0, y, 860, 288, left, hue), to = b.zone(1100, y, 860, 288, right, 'green');
        needs.forEach((text, rank) => b.note(24 + rank * 412, y + 76, text, hue, { zone: from, w: 400, h: 186 }));
        answers.forEach((text, rank) => b.note(1124 + rank * 412, y + 76, text, 'green', { zone: to, w: 400, h: 186 }));
        b.shape(876, y + 74, 208, 140, verdict, { figure: 'arrow-both', shape: 'rectangle', fill: strong(tone), color: '#ffffff', size: 20, bold: true });
      });
      b.table(0, 1040, [980, 980], [56, 90], [['Notre promesse, en une phrase|Our promise, in one sentence', 'Ce que nous ajoutons d’abord|What we add first'], ['Inscrire son enfant en cinq minutes, une fois pour toutes|Sign up your child in five minutes, once and for all', '']], { hue: 'gray', size: 20 });
    },
  },
  'carte-hypotheses': {
    name: 'Carte des hypothèses|Assumption map',
    description: 'Repérer ce que l’on croit sans l’avoir vérifié, et tester d’abord ce qui ferait tout tomber.|Spot what you believe but have not checked, and test first what would bring everything down.',
    category: 'product', also: ['design-thinking', 'prioritizing', 'project'],
    time: [45, 60], people: [3, 8],
    keywords: 'suppositions risques preuves tester lean incertitude validation|assumptions risks evidence test lean uncertainty validation',
    draw(b) {
      const W = 1900;
      b.header(W, 'Carte des hypothèses|Assumption map', 'Commencez chaque post-it par « Nous croyons que… ». En haut à droite se cachent les paris dangereux : testez-les cette semaine.|Start each note with “We believe that…”. The dangerous bets hide in the top right: test them this week.');
      const ideas = b.grid(0, 0, 2, 'Nous croyons que…|We believe that…', 'yellow', ['Les gens liront le message|People will read the message', 'Le service aura le temps|The team will have time', '', '', '', '', '', '', '', '']);
      const x = 520, w = 680, h = 440;
      const cells = [['On le sait : à surveiller|Known: keep an eye on it', 'blue', 'Vital, mais prouvé|Vital, but proven'], ['À tester tout de suite|Test right away', 'pink', 'Vital, et sans preuve|Vital, with no evidence'], ['Rien à faire|Nothing to do', 'gray', 'Prouvé, et peu important|Proven, and not very important'], ['Plus tard, peut-être|Later, maybe', 'orange', 'Sans preuve, mais sans danger|No evidence, but no danger']];
      cells.forEach(([title, hue, hint], index) => {
        const left = x + index % 2 * (w + 20), y = Math.floor(index / 2) * (h + 20), zone = b.zone(left, y, w, h, title, hue);
        b.text(left + 24, y + 60, w - 48, hint, { size: 20, color: hues[hue].ink, zone });
        if (index === 1) b.note(left + 300, y + 130, 'Les gens ont un téléphone récent|People have a recent phone', hue, { zone });
      });
      b.line(500, 900, 500, 0, { color: ink, width: 4, end: 'arrow' }); b.text(410, 0, 80, 'Vital|Vital', { size: 20, bold: true, align: 'right' }); b.text(410, 846, 80, 'Peu vital|Not vital', { size: 20, bold: true, align: 'right' });
      b.text(x, 912, 100, 'Prouvé|Proven', { size: 20, bold: true }); b.line(x + 120, 926, W - 170, 926, { color: ink, width: 4, end: 'arrow' }); b.text(W - 150, 912, 150, 'Sans preuve|No evidence', { size: 20, bold: true });
      const y = Math.max(ideas.bottom, 950) + 32;
      b.table(0, y, [560, 560, 460, 320], [56, 72, 72, 72], [['Hypothèse à tester|Assumption to test', 'Le test le plus simple|The simplest test', 'Vrai si…|True if…', 'Résultat|Result'], ['Ils ont un téléphone récent|They have a recent phone', 'Demander à 20 personnes à l’accueil|Ask 20 people at the front desk', '15 sur 20 disent oui|15 out of 20 say yes', ''], ...blank(2, 4)], { hue: 'pink', size: 20 });
    },
  },
  'plan-lancement': {
    name: 'Plan de lancement|Launch plan',
    description: 'Tout ce qui doit être prêt avant, le jour même et après, avec un nom en face de chaque tâche.|Everything that has to be ready before, on the day and afterwards, with a name next to every task.',
    category: 'product', also: ['project', 'planning'],
    time: [60, 90], people: [3, 10],
    keywords: 'mise en service go live communication marketing calendrier compte à rebours|go-to-market go live communication marketing countdown release checklist',
    draw(b) {
      const W = 1976;
      b.header(W, 'Plan de lancement|Launch plan', 'Fixez la date, puis comptez à rebours. Décidez maintenant de ce qui ferait repousser le lancement : le jour venu, personne n’osera.|Set the date, then count backwards. Decide now what would delay the launch: on the day, nobody will dare.');
      const phases = [['4 semaines avant|4 weeks before', 'blue'], ['2 semaines avant|2 weeks before', 'teal'], ['La veille|The day before', 'orange'], ['Le jour J|Launch day', 'pink'], ['Une semaine après|One week after', 'green']];
      const lines = [['Le produit|The product', ['Essai avec 10 personnes|Trial with 10 people', 'Corrections finies|Fixes complete', 'Copie de sauvegarde|Backup copy', 'Ouverture à 9 h|Open at 9 am', 'Premières corrections|First fixes']], ['Les équipes|The teams', ['Former l’accueil|Train the front desk', 'Réponses toutes prêtes|Answers prepared', 'Qui est joignable ?|Who is on call?', 'Point à midi|Check-in at noon', 'Merci à tous|Thank everyone']], ['Le public|The public', ['Annoncer la date|Announce the date', 'Affiches et courriel|Posters and email', '', 'Message d’ouverture|Opening message', 'Demander des avis|Ask for feedback']]];
      const left = 216, step = 352;
      phases.forEach(([text, hue], index) => b.shape(left + index * step, 0, step - 8, 76, text, { shape: 'block-arrow', figure: 'arrow-tag', fill: strong(hue), color: '#ffffff', size: 20, bold: true }));
      lines.forEach(([title, notes], row) => {
        const y = 100 + row * 262, zone = b.zone(0, y, W, 246, title, 'gray');
        notes.forEach((text, index) => { b.note(left + index * step, y + 62, text, phases[index][1], { zone, w: 164 }); b.note(left + index * step + 172, y + 62, '', phases[index][1], { zone, w: 164 }); });
      });
      const y = 900;
      b.table(0, y, [980, 498, 498], [56, 72, 72, 72], [['Nous repoussons si…|We delay if…', 'Qui le vérifie|Who checks', 'Quand|When'], ['Une personne sur dix n’arrive pas au bout de l’essai|One person in ten cannot finish the trial', '', 'La veille à midi|The day before, at noon'], ...blank(2, 3)], { hue: 'pink', size: 20 });
    },
  },
  'entonnoir-usage': {
    name: 'Entonnoir d’usage|Usage funnel',
    description: 'De la découverte à la recommandation : où perd-on les gens, et que peut-on essayer à cet endroit ?|From discovery to recommendation: where are people lost, and what could you try there?',
    category: 'product', also: ['strategy'],
    time: [45, 60], people: [2, 6],
    keywords: 'aarrr acquisition activation rétention conversion mesure tunnel ventes|aarrr acquisition activation retention conversion metrics sales pipeline',
    draw(b) {
      const W = 1900;
      b.header(W, 'Entonnoir d’usage|Usage funnel', 'Remplacez les chiffres par les vôtres. Travaillez l’étape où vous perdez le plus de monde, pas celle qui vous plaît le plus.|Replace the figures with your own. Work on the step where you lose the most people, not on your favorite one.');
      const zone = b.zone(0, 0, 1000, 990, 'Sur 1 000 personnes|Out of 1,000 people', 'gray', { fill: '#ffffff' });
      const steps = [['Elles nous découvrent|They discover us', '1 000|1,000', 'blue', 920], ['Elles essaient|They try us', '400', 'teal', 740], ['Elles réussissent|They succeed', '220', 'green', 580], ['Elles reviennent|They come back', '90', 'orange', 440], ['Elles en parlent|They tell others', '30', 'pink', 320]];
      steps.forEach(([text, count, hue, w], index) => {
        const y = 76 + index * 180;
        b.shape(500 - w / 2, y, w, 128, text, { shape: 'trapezoid', figure: 'manual-operation', fill: strong(hue), color: '#ffffff', size: index > 3 ? 20 : 24, bold: true, zone });
        b.shape(500 - 70, y + 134, 140, 38, count, { fill: hues[hue].note, color: hues[hue].ink, size: 20, bold: true, zone });
      });
      const why = [['Ce qui les fait partir|Why they leave', 'pink', ['Elles nous confondent avec un autre service|They confuse us with another service', 'La première page demande trop|The first page asks for too much', 'Le résultat arrive trop tard|The result comes too late', '', '']], ['Ce que nous essayons|What we try', 'green', ['Une phrase claire en haut|One clear sentence at the top', 'Trois questions au lieu de dix|Three questions instead of ten', '', '', '']]];
      why.forEach(([title, hue, notes], column) => {
        const x = 1032 + column * 442, box = b.zone(x, 0, 426, 990, title, hue);
        notes.forEach((text, index) => b.note(x + 20, 76 + index * 180, text, hue, { zone: box, w: 386, h: 162 }));
      });
      b.table(0, 1022, [900, 340, 330, 330], [56, 72], [['L’étape que nous améliorons d’abord|The step we improve first', 'Aujourd’hui|Today', 'Notre but|Our target', 'D’ici le|By'], ['Essayer : passer de la découverte au premier usage|Trying: from discovery to first use', '40 %|40%', '55 %|55%', '']], { hue: 'gray', size: 20, center: [1, 2] });
    },
  },
  'attentes-kano': {
    name: 'Attentes et satisfaction (Kano)|Expectations and satisfaction (Kano)',
    description: 'Distinguer l’indispensable, ce qui plaît à proportion et ce qui enchante, pour bien répartir l’effort.|Tell apart the must-haves, what pleases in proportion and what delights, to spend effort wisely.',
    category: 'product', also: ['prioritizing', 'research'],
    time: [45, 60], people: [2, 8],
    keywords: 'kano indispensable performance enchantement fonctions satisfaction clients|kano basic performance delighters features customer satisfaction',
    draw(b) {
      const W = 1900;
      b.header(W, 'Attentes et satisfaction|Expectations and satisfaction', 'L’indispensable ne se remarque que lorsqu’il manque. Ce qui enchante aujourd’hui sera attendu demain : revoyez la carte chaque année.|Must-haves are only noticed when missing. Today’s delight is tomorrow’s expectation: review the map every year.');
      const map = b.zone(0, 0, 900, 900, 'Comment chaque type agit|How each type behaves', 'gray', { fill: '#ffffff' });
      b.line(60, 470, 850, 470, { color: ink, width: 4, end: 'arrow', zone: map }); b.line(450, 850, 450, 90, { color: ink, width: 4, end: 'arrow', zone: map });
      b.text(480, 70, 300, 'Très satisfait|Very satisfied', { size: 20, bold: true, zone: map }); b.text(480, 836, 300, 'Très mécontent|Very unhappy', { size: 20, bold: true, zone: map });
      b.text(40, 484, 200, 'Absent|Missing', { size: 20, bold: true, zone: map }); b.text(690, 426, 180, 'Bien fait|Well done', { size: 20, bold: true, align: 'right', zone: map });
      b.line(130, 790, 800, 150, { color: hues.blue.line, width: 8, zone: map });
      b.line(150, 440, 640, 130, { color: hues.purple.line, width: 8, zone: map, bend: 0.22 });
      b.line(270, 810, 810, 540, { color: hues.pink.line, width: 8, zone: map, bend: -0.22 });
      const types = [['Ce qui enchante|What delights', 'purple', ['Un mot écrit à la main|A handwritten note', '', '', '', '']], ['Plus il y en a, mieux c’est|The more, the better', 'blue', ['Une réponse rapide|A quick reply', '', '', '', '']], ['L’indispensable|The must-haves', 'pink', ['Un site qui marche|A website that works', '', '', '', '']]];
      types.forEach(([title, hue, notes], index) => {
        const zone = b.zone(932, index * 306, 968, 288, title, hue);
        b.shape(932 + 912, index * 306 + 22, 32, 32, '', { shape: 'ellipse', fill: hues[hue].line, zone });
        b.notes(zone, 948, index * 306 + 92, notes, hue, 5, 188);
      });
      const ask = b.zone(0, 932, W, 196, 'Pour savoir où ranger une idée, posez deux questions|To place an idea, ask two questions', 'yellow');
      ['Si cela existait, qu’en penseriez-vous ?|If this existed, how would you feel?', 'Et si cela n’existait pas ?|And if it did not exist?'].forEach((text, index) => b.shape(24 + index * 934, 1004, 918, 100, text, { stroke: hues.yellow.line, size: 26, bold: true, zone: ask }));
    },
  },
};
