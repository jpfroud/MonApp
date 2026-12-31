import { blank, hues, ink, strong } from '../kit.mjs';

export default {
  'plan-de-recherche': {
    name: 'Plan de recherche|Research plan',
    description: 'Ce que l’on veut apprendre, auprès de qui, comment et pour quelle décision, avant de rencontrer les usagers.|What you want to learn, from whom, how and for which decision, before you meet users.',
    category: 'research', also: ['design-thinking', 'services', 'product'],
    time: [45, 60], people: [2, 5],
    keywords: 'étude utilisateurs protocole questions recrutement méthode ux préparation|user study protocol questions recruiting method ux preparation',
    draw(b) {
      const W = 1920;
      b.header(W, 'Plan de recherche|Research plan', 'Écrivez d’abord la décision que l’étude doit éclairer. Sans décision derrière, l’étude finira dans un tiroir.|Write down the decision this study should inform first. With no decision behind it, the study will end up in a drawer.');
      b.band(0, 0, 420, 100, 'La décision à éclairer|The decision to inform', 'purple');
      b.shape(440, 0, W - 440, 100, 'Faut-il garder le formulaire papier ?|Should we keep the paper form?', { stroke: hues.purple.line, strokeWidth: 3, size: 28, bold: true });
      const know = b.grid(0, 132, 4, 'Ce que nous voulons apprendre|What we want to learn', 'blue', ['Qui l’utilise encore, et pourquoi ?|Who still uses it, and why?', 'Où se trompe-t-on ?|Where do people go wrong?', '', '', '', '', '', '']);
      b.grid(816, 132, 2, 'On sait déjà que…|We already know', 'gray', ['Un sur trois est incomplet|One in three is incomplete', '', '', '']);
      const people = b.zone(1248, 132, 672, know.bottom - 132, 'Qui rencontrer|Who to meet', 'green');
      b.table(1272, 204, [380, 244], [48, 64, 64, 64, 64], [['Profil|Profile', 'Combien|How many'], ['A rempli le papier|Used the paper form', '4'], ['Est passé au site|Switched to the website', '3'], ['Aide un proche|Helps a relative', '2'], ['', '']], { hue: 'green', size: 20, center: [1], zone: people });
      const y = know.bottom + 32;
      b.table(0, y, [440, 560, 460, 460], [56, 76, 76, 76, 76], [['Quand|When', 'Ce que nous faisons|What we do', 'Qui|Who', 'Ce que cela donne|What it produces'], ['Semaine 1|Week 1', 'Trouver neuf personnes|Find nine people', '', 'Des rendez-vous|Appointments'], ['Semaine 2|Week 2', 'Les rencontrer, une heure chacune|Meet them for an hour each', '', 'Des notes, pas des opinions|Notes, not opinions'], ['Semaine 3|Week 3', 'Regrouper et conclure|Sort and conclude', '', 'Une page de résultats|One page of findings'], ['', '', '', '']], { hue: 'blue', size: 20 });
      const care = b.zone(0, y + 392, W, 200, 'Respecter les personnes|Respect people', 'orange');
      ['Dire à quoi serviront les notes, et demander l’accord|Say what the notes are for, and ask for consent', 'N’écrire ni nom ni détail reconnaissable|Write no names or recognizable details', 'Dire quand les notes seront effacées|Say when the notes will be deleted'].forEach((text, index) => b.shape(24 + index * 630, y + 464, 612, 104, text, { stroke: hues.orange.note, size: 22, zone: care }));
    },
  },
  'guide-entretien': {
    name: 'Guide d’entretien|Interview guide',
    description: 'Mener une heure de conversation utile : ouvrir, faire raconter, creuser et conclure, avec de la place pour les notes.|Lead a useful one-hour conversation: open, get stories, dig deeper and close, with room for notes.',
    category: 'research', also: ['design-thinking', 'services'],
    time: 60, people: [2, 3],
    keywords: 'questions ouvertes interview utilisateur écoute notes trame conversation|open questions user interview listening notes script conversation',
    draw(b) {
      const W = 1900;
      b.header(W, 'Guide d’entretien|Interview guide', 'Faites raconter la dernière fois, pas l’habitude. Laissez les silences : la suite arrive souvent juste après.|Ask about the last time, not what usually happens. Leave silences alone: the best part often comes right after.');
      const parts = [['Ouvrir|Open', '5 min', 'gray', ['Il n’y a pas de bonne réponse.|There are no right answers.', 'Puis-je prendre des notes ?|May I take notes?', 'Parlez-moi de votre journée d’hier.|Tell me about your day yesterday.']], ['Faire raconter|Get the story', '25 min', 'blue', ['Racontez-moi la dernière fois que…|Tell me about the last time you…', 'Que s’est-il passé ensuite ?|What happened next?', 'Pouvez-vous me montrer ?|Can you show me?']], ['Creuser|Dig deeper', '20 min', 'purple', ['Pourquoi était-ce important ?|Why did it matter?', 'Qu’avez-vous essayé d’autre ?|What else did you try?', 'Qu’est-ce qui vous a surpris ?|What surprised you?']], ['Conclure|Close', '10 min', 'green', ['Qu’aurais-je dû vous demander ?|What should I have asked you?', 'Qui d’autre devrais-je rencontrer ?|Who else should I meet?', 'Merci, et voici la suite.|Thank you, and here is what comes next.']]];
      b.text(620, 0, 600, 'Ce que la personne dit et fait|What the person says and does', { size: 22, bold: true });
      b.text(1284, 0, 600, 'Ce que j’en pense, à part|What I think, kept separate', { size: 22, bold: true });
      parts.forEach(([title, minutes, hue, questions], index) => {
        const y = 48 + index * 282, zone = b.zone(0, y, W, 268, title, hue);
        b.shape(440, y + 14, 130, 42, minutes, { fill: strong(hue), color: '#ffffff', size: 18, bold: true, zone });
        questions.forEach((text, rank) => b.shape(24, y + 72 + rank * 62, 546, 54, text, { stroke: hues[hue].note, size: 20, zone }));
        b.note(620, y + 24, index === 1 ? '« J’ai recommencé trois fois, puis j’ai appelé. »|“I started over three times, then I called.”' : '', 'yellow', { zone, w: 308, h: 220 }); b.note(944, y + 24, '', 'yellow', { zone, w: 308, h: 220 });
        b.note(1284, y + 24, index === 1 ? 'L’appel arrive après l’échec : le site ne rassure pas ?|The call comes after failure: is the website not reassuring?' : '', 'pink', { zone, w: 592, h: 220 });
      });
    },
  },
  'synthese-entretiens': {
    name: 'De l’observation à l’idée|From observation to idea',
    description: 'Passer de ce que l’on a vu à ce que cela veut dire, puis à ce que l’on propose, sans sauter d’étape.|Go from what you saw to what it means, then to what you suggest, without skipping a step.',
    category: 'research', also: ['design-thinking', 'product', 'services'],
    time: [60, 90], people: [2, 6],
    keywords: 'synthèse recherche enseignements insights verbatims recommandations analyse|research synthesis insights findings quotes recommendations analysis',
    draw(b) {
      const W = 2000;
      b.header(W, 'De l’observation à l’idée|From observation to idea', 'Remplissez ligne par ligne, de gauche à droite. Une idée sans observation à sa gauche est une envie, pas un résultat.|Fill in row by row, from left to right. An idea with no observation on its left is a wish, not a finding.');
      const heads = [['Ce que nous avons vu|What we saw', 'yellow', 'Un fait, une phrase entendue|A fact, a sentence you heard'], ['Ce que cela veut dire|What it means', 'blue', 'Le besoin derrière le geste|The need behind the action'], ['Ce que nous proposons|What we suggest', 'green', 'Une piste à essayer|Something to try'], ['Certitude|Certainty', 'purple', 'Vu chez…|Seen with…']];
      const widths = [600, 560, 560, 190], xs = [0, 630, 1220, 1810];
      heads.forEach(([title, hue, hint], index) => { if (index < 3) { b.band(xs[index], 0, widths[index], 64, title, hue); b.box(xs[index], 70, widths[index], 52, hint, hue, { size: 20 }); } else { b.band(xs[3], 0, 190, 64, title, hue, { size: 18 }); b.box(xs[3], 70, 190, 52, hint, hue, { size: 16 }); } });
      const rows = [['Sept personnes notent leur numéro de dossier sur la main|Seven people write their file number on their hand', 'Elles ont peur de ne pas le retrouver|They are afraid of losing it', 'L’envoyer par message dès le dépôt|Text it to them as soon as they apply', '7 sur 9|7 of 9'], ['« J’ai attendu la réponse sans oser partir en vacances »|“I waited for the answer and didn’t dare go on vacation”', 'Ne pas savoir est pire qu’attendre|Not knowing is worse than waiting', 'Afficher un délai habituel|Show a typical waiting time', '4 sur 9|4 of 9'], ['', '', '', ''], ['', '', '', '']];
      rows.forEach((row, line) => {
        const y = 150 + line * 200;
        const made = row.slice(0, 3).map((text, index) => b.note(xs[index], y, text, heads[index][1], { w: widths[index], h: 176 }));
        b.link(made[0], made[1], { route: 'straight', color: hues.gray.line, width: 4 }); b.link(made[1], made[2], { route: 'straight', color: hues.gray.line, width: 4 });
        b.shape(1830, y + 13, 150, 150, row[3], { shape: 'ellipse', fill: hues.purple.zone, stroke: hues.purple.line, strokeWidth: 3, color: hues.purple.ink, size: 20, bold: true });
      });
      const end = b.zone(0, 972, W, 250, 'Les trois choses à dire à ceux qui n’étaient pas là|Three things to tell those who were not there', 'gray');
      ['Ce qui nous a le plus surpris|What surprised us most', '', ''].forEach((text, index) => b.note(24 + index * 655, 1044, text, 'gray', { zone: end, w: 642, h: 154 }));
    },
  },
  'test-utilisabilite': {
    name: 'Test d’utilisabilité|Usability test',
    description: 'Faire essayer un service à cinq personnes et noter, tâche par tâche, qui réussit et où cela coince.|Have five people try a service and note, task by task, who succeeds and where they get stuck.',
    category: 'research', also: ['product', 'design-thinking', 'services'],
    time: [60, 120], people: [2, 4],
    keywords: 'test utilisateur ergonomie prototype observation tâches erreurs réussite ux|user testing prototype observation tasks errors success rate ux',
    draw(b) {
      const W = 1960;
      b.header(W, 'Test d’utilisabilité|Usability test', 'C’est le service que l’on teste, jamais la personne. Demandez-lui de penser tout haut, et résistez à l’envie d’aider.|You are testing the service, never the person. Ask them to think aloud, and resist the urge to help.');
      const ok = '#bfe6c8', hard = hues.yellow.note, fail = '#f9c0c6';
      [['Réussi seul|Did it alone', ok], ['Réussi avec peine|Struggled, but did it', hard], ['Pas réussi|Did not manage', fail]].forEach(([text, fill], index) => b.shape(index * 300, 0, 284, 48, text, { fill, size: 20, bold: true }));
      const marks = [['✓', '✓', '~', '✓', '✓'], ['~', '×', '~', '✓', '×'], ['✓', '~', '✓', '✓', '✓']];
      const tasks = ['Trouver la bonne page|Find the right page', 'Joindre un document|Attach a document', 'Vérifier que c’est envoyé|Check it was sent'];
      const results = ['4 sur 5|4 of 5', '1 sur 5|1 of 5', '4 sur 5|4 of 5'];
      const fills = Object.fromEntries(marks.flatMap((row, r) => row.map((mark, c) => [`${r + 1}:${c + 1}`, { '✓': ok, '~': hard, '×': fail }[mark]])));
      b.table(0, 72, [560, 180, 180, 180, 180, 180, 500], [60, 78, 78, 78, 78, 78], [['Tâche demandée|Task', 'Personne 1|Person 1', 'Personne 2|Person 2', 'Personne 3|Person 3', 'Personne 4|Person 4', 'Personne 5|Person 5', 'Réussi seul|Did it alone'], ...tasks.map((task, r) => [task, ...marks[r], results[r]]), ...blank(2, 7)], { hue: 'gray', size: 22, center: [1, 2, 3, 4, 5, 6], fills, firstBold: true });
      const y = 72 + 60 + 5 * 78 + 32;
      const seen = b.grid(0, y, 5, 'Ce que nous avons vu et entendu|What we saw and heard', 'yellow', ['Cherche un trombone, ne voit pas « Joindre »|Looks for a paperclip icon, misses “Attach”', '« C’est parti ou pas ? »|“Did it go through or not?”', '', '', '', '', '', '', '', '']);
      const fix = b.zone(1008, y, W - 1008, seen.bottom - y, 'À corriger, du plus gênant au moins gênant|To fix, most serious first', 'pink');
      ['Le bouton « Joindre » ne se voit pas|The “Attach” button is hard to see', '', ''].forEach((text, index) => { const top = y + 72 + index * 122; b.badge(1032, top + 34, index + 1, 'pink', fix); b.note(1096, top, text, 'pink', { zone: fix, w: W - 1120, h: 108 }); });
    },
  },
  'besoin-a-accomplir': {
    name: 'Ce que l’usager cherche à accomplir|Jobs to be done',
    description: 'Comprendre pourquoi quelqu’un change d’habitude : ce qui le pousse, ce qui l’attire, ce qui le retient.|Understand why someone changes habits: what pushes them, what attracts them, what holds them back.',
    category: 'research', also: ['product', 'design-thinking'],
    time: [30, 45], people: [2, 6],
    keywords: 'jtbd motivation progrès habitude inquiétude changement besoin|jtbd motivation progress habit anxiety switching need',
    draw(b) {
      const W = 1880;
      b.header(W, 'Ce que l’usager cherche à accomplir|Jobs to be done', 'Personne ne veut un formulaire : on veut une place en crèche. Cherchez le progrès attendu, pas le produit.|Nobody wants a form: people want a daycare spot. Look for the progress they are after, not the product.');
      const sentence = b.zone(0, 0, W, 240, 'En une phrase|In one sentence', 'gray');
      [['Quand…|When…', 'je reprends le travail en septembre|I go back to work in September', 'orange'], ['je veux…|I want to…', 'savoir vite si mon enfant a une place|know quickly if my child has a spot', 'blue'], ['pour…|so that…', 'organiser ma rentrée sans stress|I can plan ahead without stress', 'green']].forEach(([head, text, hue], index) => {
        const x = 24 + index * 614; b.band(x, 72, 604, 48, head, hue, { zone: sentence }); b.shape(x, 124, 604, 92, text, { stroke: hues[hue].line, size: 22, zone: sentence });
      });
      const forces = [['Ce qui le pousse à changer|What pushes them to change', 'pink', 0, 272, ['Six mois sans réponse|Six months with no answer', '', '', '']], ['Ce qui l’attire ailleurs|What attracts them elsewhere', 'green', 960, 272, ['Une réponse en deux semaines|An answer within two weeks', '', '', '']], ['Ses habitudes|Their habits', 'gray', 0, 620, ['Appeler la mairie, comme toujours|Calling city hall, as always', '', '', '']], ['Ses inquiétudes|Their worries', 'purple', 960, 620, ['Et si ma demande se perdait ?|What if my request gets lost?', '', '', '']]];
      for (const [title, hue, x, y, notes] of forces) { const zone = b.zone(x, y, 920, 252, title, hue); b.notes(zone, x + 24, y + 72, notes, hue, 4, 228); }
      b.band(0, 540, W, 60, 'Ces deux forces font avancer vers la nouveauté  →|These two forces move people toward something new  →', 'green');
      b.band(0, 888, W, 60, '←  Ces deux forces retiennent dans l’ancien|←  These two forces keep people where they are', 'gray');
      b.table(0, 984, [940, 940], [56, 90], [['Comment renforcer ce qui fait avancer|How to strengthen what moves people forward', 'Comment lever ce qui retient|How to remove what holds people back'], ['', 'Un accusé de réception immédiat|An immediate confirmation']], { hue: 'gray', size: 20 });
    },
  },
  'tri-de-cartes': {
    name: 'Tri de cartes|Card sorting',
    description: 'Laisser les gens ranger vos rubriques à leur façon, pour bâtir un menu ou un classement qui leur parle.|Let people sort your topics their own way, to build a menu or a filing system that makes sense to them.',
    category: 'research', also: ['design-thinking', 'product'],
    time: [20, 30], people: [1, 4],
    keywords: 'arborescence site menu rubriques classement navigation information|information architecture website menu categories navigation taxonomy',
    draw(b) {
      const W = 1920;
      b.header(W, 'Tri de cartes|Card sorting', 'Demandez de regrouper ce qui va ensemble, puis de nommer chaque groupe. Notez les hésitations : elles valent de l’or.|Ask people to group what belongs together, then name each group. Note where they hesitate: that is pure gold.');
      const cards = ['Carte d’identité|ID card', 'Piscine|Swimming pool', 'Crèche|Daycare', 'Collecte des déchets|Trash collection', 'Permis de construire|Building permit', 'Bibliothèque|Library', 'Cantine|School meals', 'Mariage|Marriage', 'Stationnement|Parking', 'Aide aux aînés|Senior support', 'Jardins partagés|Shared gardens', 'Petits travaux|Minor repairs', 'Centre de loisirs|Day camp', 'Actes de naissance|Birth records', 'Location de salle|Room rental', '', '', ''];
      const deck = b.zone(0, 0, 600, 1000, 'Les cartes à ranger|Cards to sort', 'gray');
      cards.forEach((text, index) => b.shape(20 + index % 2 * 284, 72 + Math.floor(index / 2) * 101, 276, 90, text, { fill: '#ffffff', stroke: hues.gray.line, size: 20, bold: true, zone: deck }));
      ['blue', 'green', 'orange', 'purple', 'pink'].forEach((hue, index) => {
        const x = 632 + index % 3 * 432, y = Math.floor(index / 3) * 510;
        const zone = b.zone(x, y, 424, 490, index ? `Groupe ${index + 1}|Group ${index + 1}` : 'Groupe 1|Group 1', hue);
        b.shape(x + 20, y + 72, 384, 64, 'Comment l’appelez-vous ?|What would you call it?', { fill: hues[hue].note, color: hues[hue].ink, size: 20, zone });
      });
      const doubt = b.zone(632 + 864, 510, 424, 490, 'Je ne sais pas où|I’m not sure where', 'yellow');
      b.text(1516, 586, 384, 'Une carte ici n’est pas une erreur : son nom n’est peut-être pas clair.|A card here is not a mistake: its name may not be clear.', { size: 20, color: hues.yellow.ink, zone: doubt });
      b.table(0, 1032, [640, 640, 640], [56, 90], [['Toujours rangées ensemble|Always sorted together', 'Rangées partout|Sorted all over the place', 'Les noms qu’ils ont inventés|The names they came up with'], ['', '', '']], { hue: 'gray', size: 20 });
    },
  },
  'carte-ecosysteme': {
    name: 'Carte de l’écosystème|Ecosystem map',
    description: 'Situer tous ceux qui gravitent autour d’un service, du plus proche au plus lointain, et les liens entre eux.|Place everyone who gravitates around a service, from closest to farthest, and the links between them.',
    category: 'research', also: ['services', 'strategy', 'design-thinking'],
    time: [45, 60], people: [3, 8],
    keywords: 'acteurs réseau cercles relations partenaires cartographie territoire|actors network circles relationships partners mapping stakeholders',
    draw(b) {
      const W = 1900, S = 1200;
      b.header(W, 'Carte de l’écosystème|Ecosystem map', 'Partez de la personne, pas de votre organisation. Tracez une liaison pour chaque échange : information, argent, confiance.|Start from the person, not from your organization. Draw a connection for every exchange: information, money, trust.');
      const map = b.zone(0, 0, S, S, 'Autour d’une famille qui déménage|Around a family that is moving', 'blue', { fill: '#ffffff' });
      const [cx, cy] = [600, 630], on = { zone: map };
      [[540, '#eef4fd'], [370, '#dbe9fb'], [200, '#c3dbf7']].forEach(([radius, fill]) => b.shape(cx - radius, cy - radius, 2 * radius, 2 * radius, '', { shape: 'ellipse', fill, stroke: '#8fb4d9', ...on }));
      const family = b.shape(cx - 90, cy - 60, 180, 120, 'La famille|The family', { shape: 'ellipse', fill: ink, color: '#ffffff', size: 22, bold: true, ...on });
      const place = (x, y, text, hue) => b.shape(cx + x - 80, cy + y - 38, 160, 76, text, { fill: '#ffffff', stroke: strong(hue), strokeWidth: 4, color: hues[hue].ink, size: 20, bold: true, ...on });
      const school = place(-10, -275, 'École|School', 'green'), work = place(288, 30, 'Employeur|Employer', 'orange'), friends = place(-288, 60, 'Voisins|Neighbors', 'pink');
      place(300, -330, 'Mairie|City hall', 'purple'); place(-330, -300, 'Banque|Bank', 'orange'); place(340, 310, 'Énergie|Utilities', 'gray'); place(-60, 440, 'Transports|Transit', 'teal');
      b.text(cx + 100, cy + 100, 90, 'Proche|Close', { size: 18, bold: true, ...on, color: hues.blue.ink }); b.text(cx - 210, cy + 220, 130, 'Régulier|Regular', { size: 18, bold: true, ...on, color: hues.blue.ink }); b.text(cx - 340, cy + 330, 160, 'Occasionnel|Occasional', { size: 18, bold: true, ...on, color: hues.blue.ink });
      b.link(family, school, { route: 'straight', color: hues.green.line, start: 'arrow' }); b.link(family, friends, { route: 'straight', color: hues.pink.line, start: 'arrow' }); b.link(family, work, { route: 'straight', color: hues.orange.line, pattern: 'dashed', start: 'arrow' });
      const more = b.grid(1232, 0, 3, 'Acteurs à placer|Actors to place', 'gray', ['Un médecin|A doctor', 'Une association|A local group', '', '', '', '']);
      const keys = b.zone(1232, more.bottom + 24, 592, 190, 'Légende|Key', 'gray');
      [['Lien solide|Strong link', undefined], ['Lien fragile|Fragile link', 'dashed']].forEach(([text, pattern], index) => { const y = more.bottom + 118 + index * 46; b.line(1256, y, 1396, y, { color: ink, width: 5, pattern, zone: keys }); b.text(1420, y - 15, 380, text, { size: 20, zone: keys }); });
      const y = more.bottom + 238;
      const learn = b.zone(1232, y, 592, S - y, 'Ce que nous remarquons|What we notice', 'yellow');
      ['Qui n’est relié à personne ?|Who is not connected to anyone?', 'Par qui passe toute l’information ?|Who does all the information go through?', ''].forEach((text, index) => b.note(1256, y + 72 + index * 143, text, 'yellow', { zone: learn, w: 544, h: 130 }));
    },
  },
};
