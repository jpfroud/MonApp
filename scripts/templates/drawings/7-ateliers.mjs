import { blank, hues } from '../kit.mjs';

export default {
  'sujets-a-la-carte': {
    name: 'Réunion sans ordre du jour|Agenda-free meeting',
    description: 'Chacun propose un sujet, le groupe vote, puis on discute huit minutes par sujet, du plus demandé au moins demandé.|Everyone suggests a topic, the group votes, then you talk for eight minutes per topic, most wanted first.',
    category: 'meetings', also: ['agile'],
    time: [45, 60], people: [4, 12],
    keywords: 'sujets participatif discussion libre échanges communauté tour de sujets|participant-led topics open discussion community of practice lean',
    draw(b) {
      const W = 1912;
      b.header(W, 'Réunion sans ordre du jour|Agenda-free meeting', 'L’ordre du jour se construit en cinq minutes, avec ceux qui sont là. Un sujet par post-it, écrit comme une question.|The agenda takes five minutes to build, with whoever is in the room. One topic per note, written as a question.');
      const y = b.steps(0, 0, W, ['Cinq minutes pour proposer, trois votes par personne.|Five minutes to suggest topics, three votes each.', 'Huit minutes par sujet. Le minuteur sonne : on vote pour continuer ou passer.|Eight minutes per topic. When the timer rings, vote to go on or move on.', 'Avant de changer de sujet, on note ce que l’on retient.|Before the next topic, write down what you take away.'], 'purple') + 40;
      const waiting = b.grid(0, y, 4, 'À discuter|To discuss', 'yellow', ['Comment mieux accueillir les nouveaux ?|How could we welcome newcomers better?', 'Que faire de nos réunions du lundi ?|What should we do with our Monday meetings?', '', '', '', '', '', '', '', '', '', '']);
      const now = b.zone(816, y, 400, waiting.bottom - y, 'En discussion|Discussing now', 'purple');
      b.note(848, y + 80, 'Glissez ici le sujet du moment|Drag the current topic here', 'purple', { zone: now, w: 336, h: 260 });
      b.text(848, y + 372, 336, 'Encore huit minutes ?|Eight more minutes?', { size: 22, bold: true, color: hues.purple.ink, zone: now });
      ['Oui, on continue|Yes, keep going', 'Peu importe|Either way', 'Non, au suivant|No, next topic'].forEach((text, index) => b.shape(848, y + 420 + index * 68, 336, 52, text, { fill: hues[['green', 'gray', 'pink'][index]].note, size: 20, zone: now }));
      b.grid(1248, y, 3, 'Discuté : ce que l’on retient|Discussed: what we keep', 'green', ['Une idée à garder, une action, un nom|One idea to keep, one action, one name', '', '', '', '', '', '', '', '']);
    },
  },
  'tete-a-tete': {
    name: 'Entretien individuel|One-on-one meeting',
    description: 'Un point régulier à deux : le moral, les sujets de chacun, l’aide attendue et ce que l’on se promet.|A regular check-in for two: how things are going, topics from both sides, support needed and what you promise each other.',
    category: 'meetings', also: ['teams'],
    time: 30, people: 2,
    keywords: 'tête-à-tête 1:1 point hebdomadaire manager responsable suivi collaborateur|1:1 one on one manager report check-in coaching',
    draw(b) {
      const W = 1760;
      b.header(W, 'Entretien individuel|One-on-one meeting', 'Chacun prépare son côté la veille. La personne accompagnée parle en premier et occupe la plus grande part du temps.|Each person fills in their side the day before. The team member speaks first and gets most of the time.');
      const mood = b.zone(0, 0, W, 250, 'Comment allez-vous en ce moment ?|How are you doing these days?', 'yellow');
      const scale = [['Épuisé|Worn out', '#f9c0c6'], ['Sous pression|Under pressure', '#ffdcb8'], ['Ça va|Fine', '#fff2a8'], ['Bien|Good', '#d7f0db'], ['En pleine forme|In top form', '#a9dfb4']];
      scale.forEach(([text, fill], index) => b.shape(32 + index * 344, 76, 320, 72, text, { shape: 'rounded-rectangle', fill, size: 22, bold: true, zone: mood }));
      b.text(32, 206, W - 64, 'Déplacez le repère sous votre réponse, puis dites pourquoi, si vous le souhaitez.|Move the marker under your answer, then say why, if you wish.', { size: 20, color: hues.yellow.ink, zone: mood });
      b.shape(858, 152, 44, 44, '', { shape: 'triangle', fill: '#5c4a00', zone: mood });
      const sides = [['Mes sujets|My topics', 'blue', ['Une réussite récente|A recent win', 'Ce qui me ralentit|What slows me down', 'Une décision attendue|A decision I need', '', '', '']], ['Les sujets de mon responsable|My manager’s topics', 'purple', ['Un retour précis|One specific piece of feedback', 'Une information à partager|Some news to share', 'Une question ouverte|An open question', '', '', '']]];
      const [mine] = sides.map(([title, hue, notes], index) => b.grid(index * 624, 282, 3, title, hue, notes));
      const help = b.zone(1248, 282, 512, mine.bottom - 282, 'L’aide dont j’ai besoin|The support I need', 'teal');
      b.note(1280, 362, 'Du temps, un avis, un contact, une formation…|Time, advice, a contact, some training…', 'teal', { zone: help, w: 448, h: 160 });
      b.note(1280, 546, '', 'teal', { zone: help, w: 448, h: 160 });
      b.table(0, mine.bottom + 32, [1000, 380, 380], [56, 68, 68, 68], [['Ce que nous nous promettons|What we promise each other', 'Qui|Who', 'Pour quand|By when'], ...blank(3, 3)], { hue: 'gray', size: 20 });
    },
  },
  'tables-tournantes': {
    name: 'Tables tournantes|Rotating tables',
    description: 'Quatre tables, quatre questions : les groupes changent de table et complètent ce que les autres ont écrit.|Four tables, four questions: groups move from table to table and build on what others wrote.',
    category: 'meetings', also: ['ideas', 'learning'],
    time: [60, 90], people: [12, 32],
    keywords: 'grand groupe conversations café rotation participatif concertation|large group conversation cafe rotation participatory consultation',
    draw(b) {
      const W = 1960;
      b.header(W, 'Tables tournantes|Rotating tables', 'Un hôte reste à chaque table et résume aux arrivants. Les autres changent de table toutes les quinze minutes.|A host stays at each table and sums up for newcomers. Everyone else moves on every fifteen minutes.');
      const tables = [['Table 1|Table 1', 'blue', 'Qu’est-ce qui marche déjà ?|What already works?'], ['Table 2|Table 2', 'green', 'Qu’est-ce qui nous manque ?|What are we missing?'], ['Table 4|Table 4', 'orange', 'Quel premier pas faire ?|What first step could we take?'], ['Table 3|Table 3', 'purple', 'Qui faut-il associer ?|Who should be involved?']];
      const w = 900, h = 560;
      const made = tables.map(([title, hue, question], index) => {
        const x = index % 2 * (w + 160), y = Math.floor(index / 2) * (h + 120);
        const zone = b.zone(x, y, w, h, title, hue);
        b.shape(x + 290, y + 170, 320, 260, question, { shape: 'ellipse', fill: '#ffffff', stroke: hues[hue].line, strokeWidth: 4, color: hues[hue].ink, size: 24, bold: true, zone });
        [[40, 88], [40, 344], [692, 88], [692, 344]].forEach(([dx, dy], rank) => b.note(x + dx, y + dy, rank ? '' : 'Une idée par post-it|One idea per note', hue, { zone }));
        return zone;
      });
      const turn = { color: '#5b7083', width: 8, route: 'straight' };
      b.link(made[0], made[1], turn); b.link(made[1], made[3], turn); b.link(made[3], made[2], turn); b.link(made[2], made[0], turn);
      const end = b.zone(0, 2 * h + 160, W, 280, 'Ce que les hôtes retiennent|What the hosts take away', 'yellow');
      for (let index = 0; index < 4; index += 1) b.note(32 + index * 478, 2 * h + 236, `Table ${index + 1} : l’idée qui revient le plus|Table ${index + 1}: the idea that came up most`, ['blue', 'green', 'purple', 'orange'][index], { zone: end, w: 462, h: 172 });
    },
  },
  'forum-ouvert': {
    name: 'Forum ouvert|Open space',
    description: 'Les participants proposent eux-mêmes les ateliers, les inscrivent dans la grille et vont là où ils sont utiles.|Participants suggest the sessions themselves, place them on the grid and go where they can help.',
    category: 'meetings', also: ['ideas'],
    time: [120, 240], people: [15, 100],
    keywords: 'open space marché aux ateliers grille événement séminaire grand groupe|unconference marketplace session grid event offsite large group',
    draw(b) {
      const W = 2000;
      b.header(W, 'Forum ouvert|Open space', 'Une grande question, des sujets proposés sur place. Qui propose un atelier l’ouvre et note ce qui s’y dit.|One big question, topics suggested on the spot. Whoever suggests a session opens it and takes notes.');
      b.band(0, 0, W, 96, 'Notre question : comment rendre nos services plus simples d’ici un an ?|Our question: how do we make our services simpler within a year?', 'purple', { size: 30 });
      const ideas = b.grid(0, 128, 2, 'Ateliers proposés|Suggested sessions', 'yellow', ['Un titre et votre prénom|A title and your first name', '', '', '', '', '', '', '']);
      const rooms = ['Salle A|Room A', 'Salle B|Room B', 'Salle C|Room C', 'Le jardin|The garden'];
      const plan = b.zone(432, 128, W - 432, ideas.bottom - 128, 'Le programme|The program', 'blue');
      const row = (ideas.bottom - 200 - 56 - 24) / 3;
      b.table(456, 200, [180, 335, 335, 335, 335], [56, row, row, row], [['Horaire|Time', ...rooms], ['10 h 00|10:00 am', '', '', '', ''], ['11 h 00|11:00 am', '', '', '', ''], ['14 h 00|2:00 pm', '', '', '', '']], { hue: 'blue', size: 20, firstBold: true, center: [1, 2, 3, 4], zone: plan });
      b.note(456 + 180 + 84, 200 + 56 + 16, 'Glissez un atelier dans une case|Drag a session into a cell', 'yellow', { zone: plan });
      const rules = ['Deux personnes suffisent pour ouvrir un atelier.|Two people are enough to open a session.', 'Un mot d’accueil à qui arrive en cours de route.|Welcome those who join halfway through.', 'Ce sujet n’est pas pour vous ? Allez en voir un autre, sans gêne.|Not the topic for you? Try another one, no hard feelings.', 'Tout est dit avant l’heure ? Libérez la salle.|Said it all early? Free up the room.'];
      const y = ideas.bottom + 32;
      rules.forEach((text, index) => b.box(index * 506, y, 482, 110, text, ['green', 'teal', 'pink', 'orange'][index], { size: 22 }));
      b.table(0, y + 142, [420, 900, 680], [56, 80, 80, 80], [['Atelier|Session', 'Ce qui en ressort|What came out of it', 'La suite, et qui la mène|Next step, and who leads it'], ...blank(3, 3)], { hue: 'gray', size: 20 });
    },
  },
  'deroule-atelier': {
    name: 'Déroulé d’atelier|Workshop plan',
    description: 'Préparer un atelier minute par minute : le but de chaque séquence, la consigne, le matériel et qui anime.|Plan a workshop minute by minute: the aim of each part, the instructions, the materials and who leads.',
    category: 'meetings', also: ['learning', 'project'],
    time: [30, 60], people: [1, 4],
    keywords: 'animation conducteur séquence facilitateur préparer séminaire timing|facilitation run sheet session plan facilitator prepare offsite timing',
    draw(b) {
      const W = 2000;
      b.header(W, 'Déroulé d’atelier|Workshop plan', 'Commencez par le résultat attendu, puis remontez. Gardez dix minutes d’avance : une séquence déborde toujours.|Start with the result you want and work backwards. Keep ten minutes in reserve: something always runs over.');
      const top = [['Le résultat attendu|The result we want', 'green', 'À la fin, nous aurons choisi…|By the end, we will have chosen…'], ['Qui vient, et pourquoi|Who is coming, and why', 'blue', 'Ceux qui décident, ceux qui font, ceux qui utilisent|Those who decide, those who do, those who use'], ['À éviter|What to avoid', 'pink', 'Un tour de table de trente minutes|A thirty-minute round of introductions']];
      top.forEach(([title, hue, hint], index) => {
        const x = index * 677;
        const zone = b.zone(x, 0, 646, 236, title, hue);
        b.note(x + 24, 72, hint, hue, { zone, w: 598, h: 140 });
      });
      const rows = [['9 h 00|9:00 am', '10 min', 'Accueillir|Welcome', 'Le but, les règles, une question pour se lancer|The aim, the ground rules, a question to warm up', 'Musique, badges|Music, name tags', ''], ['9 h 10|9:10 am', '20 min', 'Partager les faits|Share the facts', 'Trois chiffres, puis les questions du groupe|Three figures, then questions from the group', 'Une page imprimée|One printed page', ''], ['9 h 30|9:30 am', '30 min', 'Trouver des idées|Find ideas', 'Seul cinq minutes, puis par groupes de quatre|Alone for five minutes, then in groups of four', 'Post-it, feutres|Sticky notes, markers', ''], ['10 h 00|10:00 am', '15 min', 'Faire une pause|Take a break', '', 'Café, eau|Coffee, water', ''], ['10 h 15|10:15 am', '30 min', 'Choisir|Choose', 'Trois votes par personne, puis on discute les écarts|Three votes each, then talk about the differences', 'Gommettes|Sticky dots', ''], ['10 h 45|10:45 am', '15 min', 'Conclure|Wrap up', 'Qui fait quoi, pour quand, et un mot de la fin|Who does what by when, and a closing word', '', ''], ...blank(2, 6)];
      b.table(0, 268, [150, 130, 320, 760, 380, 260], [56, ...rows.map(() => 72)], [['Heure|Time', 'Durée|Length', 'But|Aim', 'Ce que l’on fait|What we do', 'Matériel|Materials', 'Qui anime|Who leads'], ...rows], { hue: 'purple', size: 20, center: [1], fills: Object.fromEntries([0, 1, 2, 3, 4, 5].map(column => [`4:${column}`, '#f7f3fd'])) });
      const y = 268 + 56 + 8 * 72 + 32;
      [['Avant|Before', 'yellow', ['Réserver la salle|Book the room', 'Envoyer l’invitation|Send the invitation', 'Essayer les outils|Test the tools', '', '']], ['Après|After', 'teal', ['Envoyer les photos|Send the photos', 'Écrire à chaque responsable|Write to each owner', 'Fixer le prochain point|Set the next check-in', '', '']]].forEach(([title, hue, notes], index) => {
        const x = index * 1016;
        const zone = b.zone(x, y, 984, 268, title, hue);
        b.notes(zone, x + 24, y + 72, notes, hue);
      });
    },
  },
  'deux-verites': {
    name: 'Deux vérités, une invention|Two truths and a lie',
    description: 'Chacun écrit trois phrases sur lui, dont une fausse. Le groupe devine laquelle : on se découvre en riant.|Each person writes three statements about themselves, one of them false. The group guesses which: a fun way to meet.',
    category: 'connecting', also: ['meetings'],
    time: [10, 20], people: [4, 8],
    keywords: 'jeu brise-glace présentation deviner équipe nouveaux|game warm-up introductions guess team newcomers',
    draw(b) {
      const W = 1880;
      b.header(W, 'Deux vérités, une invention|Two truths and a lie', 'Écrivez deux phrases vraies et une fausse, dans le désordre. Les autres posent un point sur celle qu’ils croient inventée.|Write two true statements and one false one, in any order. The others put a dot on the one they think is made up.');
      const example = ['J’ai déjà dormi dans un phare|I once slept in a lighthouse', 'Je parle à mes plantes|I talk to my plants', 'J’ai peur des papillons|I am afraid of butterflies'];
      ['blue', 'pink', 'teal', 'orange', 'purple', 'green', 'yellow', 'gray'].forEach((hue, index) => {
        const w = 452, x = index % 4 * (w + 24), y = Math.floor(index / 4) * 440;
        const card = b.zone(x, y, w, 408, index ? `Joueur ${index + 1}|Player ${index + 1}` : 'Exemple|Example', hue);
        for (let line = 0; line < 3; line += 1) {
          b.badge(x + 24, y + 90 + line * 100, line + 1, hue, card);
          b.shape(x + 84, y + 72 + line * 100, w - 108, 82, index ? '' : example[line], { stroke: hues[hue].note, size: 20, zone: card });
        }
        for (let dot = 0; dot < 7; dot += 1) b.shape(x + w - 240 + dot * 32, y + 376, 22, 22, '', { shape: 'ellipse', fill: hues[hue].line, zone: card });
      });
      b.text(0, 904, W, 'Remplacez l’exemple par vos phrases. Les points de chaque carte servent à voter. Celui dont l’invention passe inaperçue a gagné.|Replace the example with your own. Use the dots on each card to vote. If nobody spots your lie, you win.', { size: 22 });
    },
  },
  'points-communs': {
    name: 'Nos points communs|What we have in common',
    description: 'Par petits groupes, trouver ce que tout le monde partage et ce qui rend chacun unique.|In small groups, find what everyone shares and what makes each person unique.',
    category: 'connecting', also: ['teams'],
    time: [15, 20], people: [3, 4],
    keywords: 'fleur pétales présentation équipe ressemblances différences brise-glace|flower petals introductions team similarities differences warm-up',
    draw(b) {
      const W = 1800, H = 1240;
      b.header(W, 'Nos points communs|What we have in common', 'Au centre, cinq choses que vous partagez tous. Dans chaque pétale, deux choses que vous êtes seul à pouvoir écrire.|In the middle, five things you all share. In each petal, two things only you could write.');
      const garden = b.zone(0, 0, W, H, 'Notre fleur|Our flower', 'green', { fill: '#f6fbf4' });
      const [cx, cy] = [W / 2, H / 2 + 20];
      const petals = [['pink', -560, -300], ['blue', 560, -300], ['orange', 560, 300], ['purple', -560, 300]];
      for (const [hue, dx, dy] of petals) b.shape(cx + dx - 310, cy + dy - 260, 620, 520, '', { shape: 'ellipse', fill: hues[hue].zone, stroke: hues[hue].line, strokeWidth: 3, zone: garden });
      b.shape(cx - 370, cy - 330, 740, 660, '', { shape: 'ellipse', fill: '#fffbe6', stroke: '#d9b200', strokeWidth: 4, zone: garden });
      petals.forEach(([hue, dx, dy], index) => {
        const x = cx + dx + (dx < 0 ? -230 : -130), y = cy + dy;
        b.text(x, y - 130, 360, `Prénom ${index + 1}|First name ${index + 1}`, { size: 26, bold: true, color: hues[hue].ink, align: 'center', zone: garden });
        b.note(x, y - 72, index ? '' : 'J’ai un jardin sur le toit|I have a rooftop garden', hue, { zone: garden });
        b.note(x + 192, y - 72, '', hue, { zone: garden });
      });
      b.text(cx - 200, cy - 270, 400, 'Nous tous|All of us', { size: 34, bold: true, color: hues.yellow.ink, align: 'center', zone: garden });
      [[-276, -200], [-84, -200], [108, -200], [-180, 12], [12, 12]].forEach(([dx, dy], index) => b.note(cx + dx, cy + dy, ['Un plat que nous aimons tous|A dish we all love', 'Une chose déjà faite par chacun|Something each of us has done', '', '', ''][index], 'yellow', { zone: garden }));
      b.text(cx - 210, cy + 210, 420, '« Nous travaillons ici » ne compte pas !|“We work here” does not count!', { size: 20, color: hues.yellow.ink, align: 'center', zone: garden });
    },
  },
  'mode-d-emploi': {
    name: 'Mon mode d’emploi|My user manual',
    description: 'Une page pour dire aux autres comment travailler au mieux avec vous : vos horaires, vos habitudes, ce qui vous aide.|One page to tell others how to work best with you: your hours, your habits, what helps you.',
    category: 'connecting', also: ['teams'],
    time: [20, 40], people: [1, 10],
    keywords: 'préférences travail collaboration présentation personnel nouveau collègue|working preferences collaboration about me personal readme new colleague',
    draw(b) {
      const W = 1800;
      b.header(W, 'Mon mode d’emploi|My user manual', 'Dix minutes pour l’écrire, trois pour le présenter. Dites seulement ce que vous avez envie de partager.|Ten minutes to write, three to present. Share only what you are comfortable sharing.');
      const me = b.zone(0, 0, 420, 832, 'Moi|Me', 'blue');
      b.shape(100, 84, 220, 220, 'Votre photo ou un dessin|Your photo or a drawing', { shape: 'ellipse', fill: '#ffffff', stroke: hues.blue.line, color: hues.blue.ink, size: 20, zone: me });
      [['Prénom|First name', 330], ['Mon métier en cinq mots|My job in five words', 494], ['Demandez-moi…|Ask me about…', 658]].forEach(([text, y]) => {
        b.text(28, y, 364, text, { size: 20, bold: true, color: hues.blue.ink, zone: me });
        b.shape(28, y + 38, 364, 104, '', { stroke: hues.blue.note, zone: me });
      });
      const parts = [['Je travaille bien si…|I work best when…', 'green', 'J’ai deux heures sans réunion le matin|I have two meeting-free hours in the morning'], ['Ce qui me coûte|What drains me', 'pink', 'Une demande urgente sans contexte|An urgent request without context'], ['Pour me joindre|How to reach me', 'orange', 'Un message suffit ; appelez si c’est urgent|A message is fine; call if it is urgent'],
        ['Mes horaires|My hours', 'purple', 'De 8 h 30 à 17 h, absent le mercredi|8:30 am to 5 pm, off on Wednesdays'], ['Me faire un retour|Giving me feedback', 'teal', 'En tête-à-tête, avec un exemple précis|In private, with a specific example'], ['Je sais aussi…|I can also…', 'yellow', 'Tenir un micro, réparer un vélo…|Host an event, fix a bike…']];
      parts.forEach(([title, hue, hint], index) => {
        const w = 442, x = 452 + index % 3 * (w + 11), y = Math.floor(index / 3) * 424;
        const zone = b.zone(x, y, w, 408, title, hue);
        b.note(x + 20, y + 76, hint, hue, { zone, w: w - 40, h: 146 });
        b.note(x + 20, y + 242, '', hue, { zone, w: w - 40, h: 146 });
      });
    },
  },
  'bingo-rencontre': {
    name: 'Bingo des rencontres|Get-to-know-you bingo',
    description: 'Trouver une personne différente pour chaque case : de quoi lancer les conversations d’un séminaire ou d’une rentrée.|Find a different person for each square: a conversation starter for an offsite or a new season.',
    category: 'connecting', also: ['meetings'],
    time: [15, 20], people: [8, 40],
    keywords: 'jeu loto brise-glace séminaire grand groupe se connaître|game human bingo warm-up offsite large group mingle',
    draw(b) {
      const W = 1640, cell = 300, tall = 190;
      b.header(W, 'Bingo des rencontres|Get-to-know-you bingo', 'Posez la question autour de vous et écrivez un prénom par case. Une même personne ne sert qu’une fois.|Ask around and write one first name per square. Each person can only be used once.');
      const cards = [['A changé de métier|Has changed careers', 'Joue d’un instrument|Plays an instrument', 'Vient au travail à vélo|Bikes to work', 'Parle trois langues|Speaks three languages'], ['Fait son pain|Bakes bread', 'A vécu dans un autre pays|Has lived abroad', 'Se lève avant 6 h|Gets up before 6 am', 'A un animal au nom drôle|Has a pet with a funny name'],
        ['N’a jamais vu la neige|Has never seen snow', 'Jardine, même sur un balcon|Gardens, even on a balcony', 'Est ici depuis moins d’un an|Joined less than a year ago', 'Sait coudre|Can sew'], ['A couru plus de 10 km|Has run more than 6 miles', 'Préfère le thé|Prefers tea', 'A déjà chanté en public|Has sung in public', 'Lit un livre en ce moment|Is reading a book right now']];
      const board = b.zone(0, 0, 4 * cell + 48, 4 * tall + 96, 'Trouvez quelqu’un qui…|Find someone who…', 'purple');
      const tints = ['blue', 'pink', 'yellow', 'teal', 'orange', 'purple', 'green'];
      cards.forEach((row, r) => row.forEach((text, c) => {
        const x = 24 + c * cell, y = 72 + r * tall, hue = tints[(r * 4 + c * 3) % 7];
        b.shape(x + 6, y + 6, cell - 12, 100, text, { fill: hues[hue].note, color: hues[hue].ink, size: 20, bold: true, zone: board });
        b.shape(x + 6, y + 112, cell - 12, 64, r + c ? '' : 'Prénom|First name', { stroke: hues[hue].note, color: '#5b7083', size: 18, zone: board });
      }));
      const x = 4 * cell + 80;
      b.band(x, 0, W - x, 64, 'Pour gagner|How to win', 'purple');
      b.box(x, 88, W - x, 180, 'Une ligne, une colonne ou une diagonale : criez « Bingo ! »|A row, a column or a diagonal: shout “Bingo!”', 'purple', { size: 22 });
      b.band(x, 308, W - x, 64, 'Puis, ensemble|Then, together', 'teal');
      b.box(x, 396, W - x, 220, 'Le gagnant présente ses quatre personnes au groupe, avec une anecdote chacune.|The winner introduces their four people to the group, with a story for each.', 'teal', { size: 22 });
      b.shape(x + 46, 656, 220, 200, 'Bingo|Bingo', { shape: 'star', fill: '#ffd23f', stroke: '#e8a400', color: '#5c4a00', size: 18, bold: true });
    },
  },
  'mur-de-mercis': {
    name: 'Mur de mercis|Thank-you wall',
    description: 'Dire merci par écrit, à une personne et pour un geste précis. À ouvrir en fin de projet, d’année ou de semaine.|Say thank you in writing, to one person and for one specific thing. Open it at the end of a project, a year or a week.',
    category: 'connecting', also: ['reviewing', 'teams'],
    time: 15, people: [4, 30],
    keywords: 'reconnaissance gratitude félicitations kudos remerciements pot de départ|appreciation gratitude recognition kudos celebration farewell',
    draw(b) {
      const W = 1864;
      b.header(W, 'Mur de mercis|Thank-you wall', 'Un merci précis fait plus plaisir qu’un grand compliment : dites à qui, pour quel geste, et ce que cela a changé.|A specific thank-you means more than big praise: say who, for what, and what it changed.');
      const walls = [['Merci de m’avoir aidé|Thanks for helping me', 'pink', 'Anne, tu as relu mon dossier un vendredi soir…|Anne, you reviewed my file on a Friday night…'], ['Merci de m’avoir appris|Thanks for teaching me', 'orange', 'Grâce à toi, je sais maintenant…|Thanks to you, I now know how to…'], ['Merci pour ta bonne humeur|Thanks for the good mood', 'yellow', 'Tes histoires du lundi matin…|Your Monday morning stories…'], ['Merci pour ton courage|Thanks for your courage', 'purple', 'Tu as dit ce que tout le monde pensait|You said what everyone was thinking']];
      walls.forEach(([title, hue, hint], index) => {
        const w = 916, x = index % 2 * (w + 32), y = Math.floor(index / 2) * 520;
        const zone = b.zone(x, y, w, 488, title, hue);
        b.shape(x + w - 78, y + 14, 52, 46, '', { shape: 'star', fill: hues[hue].line, zone });
        b.note(x + 30, y + 84, hint, hue, { zone, w: 260, h: 168 });
        for (let rank = 0; rank < 5; rank += 1) {
          const [dx, dy] = [[314, 84], [506, 84], [698, 84], [30, 276], [222, 276]][rank];
          b.note(x + dx, y + dy, '', hue, { zone });
        }
        b.note(x + 414, y + 276, '', hue, { zone, w: 452, h: 168 });
      });
    },
  },
};
