import { hues, ink, strong } from '../kit.mjs';

export default {
  'comment-pourrions-nous': {
    name: 'Comment pourrions-nous… ?|How might we…?',
    description: 'Transformer un constat en bonnes questions, ni trop larges ni trop étroites, avant de chercher des idées.|Turn an observation into good questions, neither too broad nor too narrow, before looking for ideas.',
    category: 'ideas', also: ['design-thinking', 'product'],
    time: [20, 30], people: [3, 8],
    keywords: 'cpn reformuler défi question problème créativité cadrage|hmw reframe challenge question problem statement creativity framing',
    draw(b) {
      const W = 1960;
      b.header(W, 'Comment pourrions-nous… ?|How might we…?', 'Partez d’un fait observé. Écrivez beaucoup de questions, puis gardez celle qui donne tout de suite des idées.|Start from something you observed. Write many questions, then keep the one that sparks ideas right away.');
      const fact = b.zone(0, 0, 420, 520, 'Ce que l’on a observé|What we observed', 'orange');
      b.note(24, 76, 'Des usagers appellent pour savoir où en est leur demande|People call to find out where their request stands', 'orange', { zone: fact, w: 372, h: 200 });
      b.note(24, 296, '', 'orange', { zone: fact, w: 372, h: 200 });
      const ways = [['Changer de point de vue|Change the point of view', 'Comment l’accueil répondrait-il sans chercher ?|How might the front desk answer without searching?', 'blue'], ['Supprimer le problème|Remove the problem', 'Comment rendre cet appel inutile ?|How might we make the call unnecessary?', 'green'], ['Garder le meilleur|Build on the good', 'Comment faire de cet appel un bon moment ?|How might we make the call a good moment?', 'yellow'], ['Exagérer|Exaggerate', 'Comment répondre avant même la question ?|How might we answer before they even ask?', 'purple'], ['Découper|Break it down', 'Comment dire seulement la prochaine étape ?|How might we just show the next step?', 'teal'], ['Emprunter ailleurs|Borrow from elsewhere', 'Comment font ceux qui livrent des colis ?|How do parcel companies do it?', 'pink']];
      ways.forEach(([title, example, hue], index) => {
        const x = 520 + index % 3 * 486, y = Math.floor(index / 3) * 268;
        const zone = b.zone(x, y, 468, 252, title, hue);
        b.note(x + 24, y + 72, example, hue, { zone, w: 200, h: 156 });
        b.note(x + 244, y + 72, '', hue, { zone, w: 200, h: 156 });
      });
      b.shape(436, 226, 72, 68, '', { shape: 'block-arrow', fill: hues.orange.line });
      const y = 552;
      b.band(0, y, 420, 130, 'La question que nous gardons|The question we keep', 'green', { size: 26 });
      b.shape(440, y, W - 440, 130, 'Comment pourrions-nous…|How might we…', { stroke: hues.green.line, strokeWidth: 4, size: 30, bold: true });
      const checks = ['Trop large ? Personne ne sait par où commencer.|Too broad? Nobody knows where to start.', 'Trop étroite ? La réponse est déjà dedans.|Too narrow? The answer is already in it.', 'Juste bien ? Cinq idées viennent en une minute.|Just right? Five ideas come within a minute.'];
      checks.forEach((text, index) => b.box(index * 660, y + 158, 640, 84, text, ['pink', 'orange', 'green'][index], { size: 22 }));
    },
  },
  'huit-esquisses': {
    name: 'Huit esquisses en huit minutes|Eight sketches in eight minutes',
    description: 'Dessiner huit solutions différentes, une par minute, pour dépasser la première idée.|Sketch eight different solutions, one per minute, to get past the first idea.',
    category: 'ideas', also: ['design-thinking', 'product'],
    time: [20, 30], people: [2, 8],
    keywords: 'croquis dessin rapide idéation cadre minute solution écran|crazy fast drawing ideation frames minute solution screen',
    draw(b) {
      const W = 1840;
      b.header(W, 'Huit esquisses en huit minutes|Eight sketches in eight minutes', 'Une minute par cadre, au crayon ou avec des formes. Des traits et des mots suffisent : on cherche des idées, pas de beaux dessins.|One minute per frame, with the pen or with shapes. Lines and words are enough: you want ideas, not pretty drawings.');
      const nudges = ['La première idée|Your first idea', 'La plus simple|The simplest one', 'Sans aucun écran|No screen at all', 'Pour un enfant|For a child', 'Avec un budget illimité|With no budget limit', 'En dix secondes|In ten seconds', 'L’inverse de la première|The opposite of the first', 'La plus folle|The wildest one'];
      nudges.forEach((text, index) => {
        const hue = ['blue', 'teal', 'green', 'yellow', 'orange', 'pink', 'purple', 'gray'][index];
        const x = index % 4 * 465, y = Math.floor(index / 4) * 432;
        const frame = b.zone(x, y, 445, 412, text, hue, { fill: '#ffffff' });
        b.badge(x + 385, y + 14, index + 1, hue, frame);
        if (index) return;
        // Un exemple fait de traits : un écran, un bouton, une bulle.
        b.shape(x + 60, y + 100, 150, 250, '', { fill: '#f5f7f9', stroke: ink, zone: frame });
        for (const line of [140, 170, 200]) b.line(x + 80, y + line, x + 190, y + line, { color: '#8b9aa6', width: 4, zone: frame, layer: 1 });
        b.shape(x + 80, y + 290, 110, 36, '', { fill: hues.blue.line, zone: frame });
        b.shape(x + 236, y + 130, 180, 120, 'Votre dossier est prêt !|Your file is ready!', { figure: 'bubble-square-left', fill: hues.blue.note, size: 18, zone: frame });
      });
      const y = 892;
      const kept = b.zone(0, y, W, 260, 'Mes deux préférées, et pourquoi|My two favorites, and why', 'green');
      ['Le numéro 3, parce que tout le monde peut s’en servir|Number 3, because anyone can use it', ''].forEach((text, index) => b.note(24 + index * 908, y + 76, text, 'green', { zone: kept, w: 884, h: 160 }));
    },
  },
  scamper: {
    name: 'SCAMPER : sept façons de transformer une idée|SCAMPER: seven ways to transform an idea',
    description: 'Sept questions pour faire évoluer un service, un objet ou une procédure qui existe déjà.|Seven questions to improve a service, an object or a procedure that already exists.',
    category: 'ideas', also: ['product', 'design-thinking'],
    time: [30, 45], people: [2, 8],
    keywords: 'substituer combiner adapter modifier éliminer inverser créativité amélioration|substitute combine adapt modify eliminate reverse creativity improve',
    draw(b) {
      const W = 1976;
      b.header(W, 'SCAMPER', 'Choisissez une chose qui existe déjà, puis passez-la à chaque question. Trois minutes par lettre, sans juger.|Pick something that already exists, then run it through each question. Three minutes per letter, no judging.');
      b.band(0, 0, 420, 96, 'Ce que nous transformons|What we are transforming', 'gray');
      b.shape(440, 0, W - 440, 96, 'L’accueil d’un nouveau collègue|Welcoming a new colleague', { stroke: hues.gray.line, size: 26 });
      const letters = [['S', 'Substituer|Substitute', 'pink', 'Que remplacer ?|What could we replace?', 'Le livret papier par une visite|The booklet with a tour'], ['C', 'Combiner|Combine', 'orange', 'Que réunir ?|What could we merge?', 'Accueil et déjeuner d’équipe|Welcome and team lunch'], ['A', 'Adapter|Adapt', 'yellow', 'Que copier ailleurs ?|What could we borrow?', 'Le parrain des écoles|School buddy systems'], ['M', 'Modifier|Modify', 'green', 'Que grossir ou réduire ?|What could we enlarge or shrink?', 'Un mois au lieu d’un jour|A month instead of a day'],
        ['P', 'Proposer|Put to use', 'teal', 'Quel autre usage ?|What other use?', 'Accueillir aussi les stagiaires|Welcome interns too'], ['E', 'Éliminer|Eliminate', 'blue', 'Que retirer ?|What could we remove?', 'Les formulaires en double|Duplicate forms'], ['R', 'Renverser|Reverse', 'purple', 'Que faire à l’envers ?|What could we flip?', 'Le nouveau pose les questions|The newcomer asks the questions']];
      letters.forEach(([letter, title, hue, question, example], index) => {
        const x = index * 284.5, w = 269;
        b.band(x, 128, w, 120, letter, hue, { size: 64 });
        const zone = b.zone(x, 264, w, 712, title, hue);
        b.text(x + 20, 324, w - 40, question, { size: 20, bold: true, color: hues[hue].ink, zone });
        [example, '', ''].forEach((text, rank) => b.note(x + 40, 396 + rank * 190, text, hue, { zone, w: 189, h: 176 }));
      });
      b.actions(1008, W, { rows: 2, example: 'L’idée que nous essayons d’abord|The idea we try first' });
    },
  },
  'fleur-de-lotus': {
    name: 'Fleur de lotus|Lotus blossom',
    description: 'Déplier un sujet en huit thèmes, puis chaque thème en huit idées : jusqu’à soixante-quatre pistes en une page.|Unfold a topic into eight themes, then each theme into eight ideas: up to sixty-four leads on one page.',
    category: 'ideas', also: ['planning'],
    time: [30, 60], people: [1, 6],
    keywords: 'grille 9x9 thèmes explorer approfondir idées objectifs pétales|9x9 grid themes explore expand ideas goals petals',
    draw(b) {
      const size = 9, cell = 148, W = size * cell + 48;
      b.header(W, 'Fleur de lotus|Lotus blossom', 'Écrivez le sujet au centre et huit thèmes autour. Recopiez chaque thème au cœur du pétale de même couleur, puis remplissez ses huit cases.|Write the topic in the middle and eight themes around it. Copy each theme to the heart of the petal of the same color, then fill its eight squares.');
      const themes = [['Accueil|Welcome', 'pink'], ['Horaires|Hours', 'orange'], ['Lieux|Places', 'yellow'], ['Livres|Books', 'green'], null, ['Ateliers|Events', 'teal'], ['Jeunes|Young people', 'blue'], ['En ligne|Online', 'purple'], ['Voisins|Neighbors', 'gray']];
      const flower = b.zone(0, 0, W, size * cell + 96, 'Notre bibliothèque de quartier|Our neighborhood library', 'gray', { fill: '#ffffff' });
      const example = ['Un café à l’entrée|Coffee at the door', 'Un plan clair|A clear map'];
      for (let block = 0; block < 9; block += 1) for (let square = 0; square < 9; square += 1) {
        const x = 24 + (block % 3 * 3 + square % 3) * cell, y = 72 + (Math.floor(block / 3) * 3 + Math.floor(square / 3)) * cell;
        const gapX = (block % 3 - 1) * 4, gapY = (Math.floor(block / 3) - 1) * 4;
        const hue = block === 4 ? square === 4 ? null : themes[square][1] : themes[block][1];
        const heart = square === 4;
        const text = block === 4 ? heart ? 'Notre sujet|Our topic' : themes[square][0] : heart ? themes[block][0] : block === 0 && square < 2 ? example[square] : '';
        b.shape(x + 5 + gapX, y + 5 + gapY, cell - 10, cell - 10, text, { fill: hue ? block === 4 || heart ? strong(hue) : hues[hue].note : ink,
          color: hue && block !== 4 && !heart ? hues[hue].ink : '#ffffff', size: 18, bold: block === 4 || heart, zone: flower });
      }
    },
  },
  'ecriture-tournante': {
    name: 'Écriture tournante|Brainwriting relay',
    description: 'Chacun écrit trois idées en silence, puis passe sa ligne au voisin qui les prolonge. Tout le monde contribue autant.|Everyone writes three ideas in silence, then passes the row to a neighbor who builds on them. Everyone contributes equally.',
    category: 'ideas', also: ['design-thinking', 'meetings'],
    time: [20, 30], people: [4, 6],
    keywords: '6-3-5 brainwriting silence rebondir idées écrites tour|6-3-5 brainwriting silent build on ideas written rounds',
    draw(b) {
      const W = 1960, row = 184;
      b.header(W, 'Écriture tournante|Brainwriting relay', 'Cinq minutes par tour. Au signal, descendez d’une ligne : lisez ce qui s’y trouve et prolongez, détournez ou combinez.|Five minutes per round. At the signal, move down one row: read what is there, then extend it, twist it or combine it.');
      b.band(0, 0, W, 72, 'Notre question : comment réduire les déchets de la cantine ?|Our question: how could we cut cafeteria waste?', 'teal', { size: 28 });
      const plan = b.zone(0, 104, W, 6 * row + 156, 'Trois idées par ligne et par tour|Three ideas per row and per round', 'teal');
      const rounds = ['Tour 1|Round 1', 'Tour 2|Round 2', 'Tour 3|Round 3'];
      const third = (W - 236) / 3;
      rounds.forEach((text, index) => b.band(204 + index * (third + 4), 176, third - 8, 48, text, ['green', 'blue', 'purple'][index], { size: 22, zone: plan }));
      for (let line = 0; line < 6; line += 1) {
        const y = 240 + line * row;
        b.shape(24, y, 160, row - 16, `Ligne ${line + 1}|Row ${line + 1}`, { fill: '#ffffff', stroke: hues.teal.line, color: hues.teal.ink, size: 22, bold: true, zone: plan });
        rounds.forEach((_, round) => {
          for (let idea = 0; idea < 3; idea += 1) {
            const text = line || idea > 1 ? '' : [['Des portions au choix|Choice of portion sizes', 'Peser les restes|Weigh the leftovers'], ['Demander la veille|Ask the day before', 'Afficher le poids|Display the weight'], ['Un menu surprise le vendredi|A surprise menu on Fridays', '']][round][idea];
            b.note(204 + round * (third + 4) + idea * ((third - 8) / 3), y, text, ['green', 'blue', 'purple'][round], { zone: plan, w: (third - 8) / 3 - 8, h: row - 16 });
          }
        });
      }
    },
  },
  'idees-inversees': {
    name: 'Le problème à l’envers|Reverse brainstorming',
    description: 'Chercher comment rendre la situation pire, puis retourner chaque mauvaise idée en bonne solution.|Look for ways to make things worse, then flip each bad idea into a good solution.',
    category: 'ideas', also: ['solving'],
    time: [30, 40], people: [3, 10],
    keywords: 'inverse sabotage pire idée retournement créativité blocage|reverse worst idea sabotage flip creativity stuck',
    draw(b) {
      const W = 1880;
      b.header(W, 'Le problème à l’envers|Reverse brainstorming', 'Il est plus facile, et plus drôle, de tout gâcher. Allez-y franchement, puis retournez chaque idée comme un gant.|It is easier, and more fun, to ruin everything. Go for it, then turn each idea inside out.');
      b.box(0, 0, 900, 110, 'Notre but : des réunions utiles et courtes|Our goal: short, useful meetings', 'green', { size: 26, bold: true });
      b.shape(912, 24, 56, 62, '', { shape: 'block-arrow', fill: hues.pink.line });
      b.box(980, 0, 900, 110, 'À l’envers : comment rendre nos réunions insupportables ?|Flipped: how could we make our meetings unbearable?', 'pink', { size: 26, bold: true });
      const zones = [b.zone(0, 142, 900, 718, 'Tout pour échouer|How to fail for sure', 'pink'), b.zone(980, 142, 900, 718, 'Le contraire, en mieux|The opposite, only better', 'green')];
      const pairs = [['Inviter tout le monde, au cas où|Invite everyone, just in case', 'Inviter seulement ceux qui décident ou qui font|Invite only those who decide or do'], ['Ne jamais dire pourquoi on est là|Never say why we are here', 'Écrire le but dans l’invitation|Put the aim in the invitation'], ['Finir une heure trop tard|Finish an hour late', 'Finir cinq minutes plus tôt|Finish five minutes early'], ['', ''], ['', '']];
      pairs.forEach(([bad, good], index) => {
        const y = 218 + index * 126;
        const from = b.note(24, y, bad, 'pink', { zone: zones[0], w: 852, h: 110 });
        const to = b.note(1004, y, good, 'green', { zone: zones[1], w: 852, h: 110 });
        b.link(from, to, { route: 'straight', color: hues.gray.line, width: 5 });
      });
      b.actions(892, W, { rows: 2, example: 'Le retournement que nous essayons d’abord|The flip we try first' });
    },
  },
  'regards-croises': {
    name: 'Regards croisés sur une idée|One idea, many viewpoints',
    description: 'Examiner une idée avec les yeux de six personnes concernées, pour la renforcer avant de la défendre.|Look at an idea through the eyes of six people it affects, to strengthen it before you defend it.',
    category: 'ideas', also: ['prioritizing', 'design-thinking'],
    time: [30, 45], people: [3, 8],
    keywords: 'points de vue rôles perspectives critique constructive améliorer proposition|perspectives roles viewpoints constructive critique improve proposal',
    draw(b) {
      const W = 1900, H = 1066;
      b.header(W, 'Regards croisés sur une idée|One idea, many viewpoints', 'Tout le monde adopte le même regard en même temps, cinq minutes chacun. On ne défend rien : on écrit ce que cette personne dirait.|Everyone takes the same viewpoint at the same time, five minutes each. Defend nothing: write what that person would say.');
      const room = b.zone(0, 0, W, H, 'Autour de notre idée|Around our idea', 'gray');
      const on = { zone: room };
      const center = b.shape(700, 470, 500, 240, 'Un guichet mobile dans les villages|A mobile service desk for villages', { shape: 'ellipse', fill: '#ffffff', stroke: ink, strokeWidth: 5, size: 28, bold: true, ...on });
      const views = [['Qui s’en servira|The person using it', 'blue', 40, 76, 'Est-ce que cela me simplifie la vie ?|Does it make my life easier?'], ['Qui le fera tourner|The person running it', 'orange', 662, 76, 'Avec quel temps, quel matériel ?|With what time, what equipment?'], ['Qui paie|The person paying', 'green', 1284, 76, 'Que coûte l’idée la troisième année ?|What does it cost in year three?'],
        ['Qui y perd|The person losing out', 'pink', 40, 790, 'Que vais-je devoir abandonner ?|What will I have to give up?'], ['Qui n’y croit pas|The skeptic', 'gray', 662, 790, 'Pourquoi cela marcherait-il cette fois ?|Why would it work this time?'], ['Qui arrive dans dix ans|The person in ten years', 'purple', 1284, 790, 'Qu’est-ce qui aura mal vieilli ?|What will have aged badly?']];
      for (const [title, hue, x, y, hint] of views) {
        b.band(x, y, 576, 56, title, hue, on);
        b.notes(room, x + 12, y + 72, [hint, '', ''], hue);
        if (y > 400) b.link(b.shape(x + 268, y - 54, 40, 40, '', { shape: 'ellipse', fill: hues[hue].line, ...on }), center, { color: hues[hue].line, end: 'none', route: 'straight', width: 5 });
        else b.link(b.shape(x + 268, y + 250, 40, 40, '', { shape: 'ellipse', fill: hues[hue].line, ...on }), center, { color: hues[hue].line, end: 'none', route: 'straight', width: 5 });
      }
      b.table(0, H + 32, [950, 950], [56, 130], [['Notre idée, renforcée|Our idea, made stronger', 'La question à laquelle nous ne savons pas répondre|The question we cannot answer yet'], ['', '']], { hue: 'gray', size: 20 });
    },
  },
  affinites: {
    name: 'Regrouper par affinités|Affinity clusters',
    description: 'Mettre de l’ordre dans une masse d’idées ou d’observations : on rapproche, on nomme, on en tire l’essentiel.|Bring order to a mass of ideas or observations: move together, name, and draw out what matters.',
    category: 'ideas', also: ['research', 'design-thinking'],
    time: [30, 60], people: [3, 8],
    keywords: 'diagramme d’affinités tri regroupement thèmes synthèse kj classer|affinity diagram sorting grouping themes synthesis kj cluster',
    draw(b) {
      const W = 1992;
      b.header(W, 'Regrouper par affinités|Affinity clusters', 'Déplacez les post-it en silence. Donnez un nom à un groupe seulement quand il est formé, et laissez les solitaires tranquilles.|Move the notes in silence. Name a group only once it has formed, and leave the loners alone.');
      const y = b.steps(0, 0, W, ['Versez tout, une idée par post-it.|Pour everything in, one idea per note.', 'Rapprochez ce qui va ensemble.|Move together what belongs together.', 'Nommez chaque groupe d’une phrase.|Name each group with a sentence.', 'Dites ce que cela vous apprend.|Say what it teaches you.'], 'purple') + 36;
      const loose = b.grid(0, y, 3, 'En vrac|Unsorted', 'gray', ['Je ne sais jamais qui appeler|I never know who to call', 'Le formulaire est trop long|The form is too long', 'On m’a répondu très vite|I got a reply very quickly', '', '', '', '', '', '', '', '', '', '', '', '']);
      const groups = [['Se repérer|Finding your way', 'blue', ['Trop de numéros|Too many phone numbers']], ['Remplir|Filling in', 'orange', ['Des mots compliqués|Complicated words']], ['Être accueilli|Being welcomed', 'green', ['Une voix aimable|A friendly voice']], ['Un groupe à nommer|A group to name', 'purple', ['']]];
      const w = 672, h = (loose.bottom - y - 24) / 2;
      groups.forEach(([title, hue, [first]], index) => {
        const x = 624 + index % 2 * (w + 24), top = y + Math.floor(index / 2) * (h + 24);
        const zone = b.zone(x, top, w, h, title, hue);
        b.notes(zone, x + 24, top + 72, [first, '', ''], hue);
        b.text(x + 24, top + 256, w - 48, 'Ce que ce groupe nous dit :|What this group tells us:', { size: 20, bold: true, color: hues[hue].ink, zone });
        b.shape(x + 24, top + 290, w - 48, h - 314, index ? '' : 'Les gens cherchent une personne, pas un service|People look for a person, not a department', { stroke: hues[hue].note, size: 22, zone });
      });
      const last = b.zone(0, loose.bottom + 24, W, 170, 'Ce que nous retenons|What we take away', 'yellow');
      b.shape(24, loose.bottom + 88, W - 48, 60, 'Trois phrases, que quelqu’un d’absent comprendrait|Three sentences someone who was away would understand', { stroke: hues.yellow.note, size: 22, zone: last });
    },
  },
  'scenario-images': {
    name: 'Scénario en images|Storyboard',
    description: 'Raconter en six images comment une personne vit un service, du premier souci à la solution.|Tell in six pictures how someone experiences a service, from the first worry to the solution.',
    category: 'research', also: ['design-thinking', 'ideas', 'product'],
    time: [30, 45], people: [2, 6],
    keywords: 'storyboard histoire bande dessinée vignettes parcours expérience|story comic frames journey experience narrative scenes',
    draw(b) {
      const W = 1880, w = 605, h = 470;
      b.header(W, 'Scénario en images|Storyboard', 'Dessinez avec des formes et des traits, sans chercher à faire joli. Sous chaque image : ce que la personne fait, pense ou ressent.|Draw with shapes and lines, no need to be pretty. Under each picture: what the person does, thinks or feels.');
      const scenes = [['1. Un souci|1. A worry', 'blue', 'Nadia a perdu un papier important|Nadia has lost an important document'], ['2. Une recherche|2. A search', 'teal', 'Elle cherche sur son téléphone|She searches on her phone'], ['3. Un doute|3. A doubt', 'orange', 'Elle ne comprend pas la page|She does not understand the page'], ['4. Une rencontre|4. An encounter', 'purple', ''], ['5. Une solution|5. A solution', 'green', ''], ['6. Et après|6. And then', 'yellow', '']];
      scenes.forEach(([title, hue, caption], index) => {
        const x = index % 3 * (w + 32.5), y = Math.floor(index / 3) * (h + 32);
        const zone = b.zone(x, y, w, h, title, hue);
        b.shape(x + 20, y + 68, w - 40, 270, '', { shape: 'rectangle', fill: '#ffffff', stroke: hues[hue].line, zone });
        b.shape(x + 20, y + 350, w - 40, 100, caption || 'Que se passe-t-il ?|What happens?', { fill: hues[hue].note, color: hues[hue].ink, size: 22, zone });
        const on = { zone }, line = (x1, y1, x2, y2, bend) => b.line(x + x1, y + y1, x + x2, y + y2, { color: ink, width: 6, zone, layer: 1, bend });
        const person = left => { b.shape(x + left - 28, y + 130, 56, 56, '', { shape: 'ellipse', fill: '#ffdcb8', stroke: ink, strokeWidth: 4, ...on }); line(left, 188, left, 262); line(left, 262, left - 26, 326); line(left, 262, left + 26, 326); line(left - 38, 222, left + 38, 222); };
        if (index === 0) { person(150); b.shape(x + 230, y + 90, 200, 130, '?', { shape: 'ellipse', figure: 'bubble-thought-left', fill: '#ffffff', stroke: ink, size: 48, bold: true, ...on }); }
        if (index === 1) { person(150); b.shape(x + 290, y + 110, 110, 200, '', { fill: '#f5f7f9', stroke: ink, strokeWidth: 4, ...on }); for (const top of [150, 180, 210]) line(308, top, 382, top); }
        if (index === 2) { person(420); b.shape(x + 70, y + 100, 260, 200, '', { shape: 'rectangle', fill: '#f5f7f9', stroke: ink, strokeWidth: 4, ...on }); b.shape(x + 140, y + 140, 120, 110, '!', { shape: 'triangle', fill: '#ffd23f', stroke: ink, size: 36, bold: true, ...on }); }
      });
    },
  },
};
