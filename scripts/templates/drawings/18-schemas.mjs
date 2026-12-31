import { hues, ink, strong } from '../kit.mjs';

export default {
  logigramme: {
    name: 'Logigramme|Flowchart',
    description: 'Un schéma de décision prêt à reprendre, avec sa légende : début, action, question, document et fin.|A ready-to-adapt flow diagram with its key: start, action, question, document and end.',
    category: 'diagrams', also: ['solving', 'services'],
    time: [20, 45], people: [1, 6],
    keywords: 'organigramme procédure algorithme étapes diagramme de flux processus|flow diagram procedure algorithm steps process chart decision',
    draw(b) {
      const W = 1960;
      b.header(W, 'Logigramme|Flowchart', 'Un verbe par action, une question par losange. Tirez une flèche depuis le bord d’une forme : la suivante se crée au bout.|One verb per action, one question per diamond. Drag an arrow from the edge of a shape: the next one appears at its end.');
      const y = 60;
      const act = (x, top, text, more) => b.shape(x, top, 250, 110, text, { fill: hues.blue.zone, stroke: hues.blue.line, strokeWidth: 3, color: hues.blue.ink, size: 20, bold: true, ...more });
      const start = act(0, y, 'Demande d’un livre|A book request', { figure: 'terminator', fill: hues.green.note, stroke: hues.green.line, color: hues.green.ink });
      const look = act(310, y, 'Chercher dans le catalogue|Search the catalog');
      const known = b.shape(620, y - 55, 320, 220, 'En rayon ?|In stock?', { shape: 'diamond', fill: hues.yellow.zone, stroke: hues.yellow.line, strokeWidth: 3, color: hues.yellow.ink, size: 22, bold: true });
      const lend = act(1030, y, 'Prêter le livre|Lend the book');
      const slip = act(1340, y, 'Fiche de prêt|Loan slip', { shape: 'rectangle', figure: 'document', fill: hues.purple.zone, stroke: hues.purple.line, color: hues.purple.ink });
      const end = act(1660, y, 'Livre rendu|Book returned', { figure: 'terminator', fill: hues.pink.note, stroke: hues.pink.line, color: hues.pink.ink });
      const elsewhere = b.shape(620, y + 270, 320, 220, 'Ailleurs ?|Elsewhere?', { shape: 'diamond', fill: hues.yellow.zone, stroke: hues.yellow.line, strokeWidth: 3, color: hues.yellow.ink, size: 22, bold: true });
      const order = act(1030, y + 325, 'Le faire venir|Request a transfer'); const suggest = act(310, y + 325, 'Proposer un autre titre|Suggest another title');
      const e = { sides: ['e', 'w'] };
      b.link(start, look, e); b.link(look, known, e); b.link(known, lend, { ...e, text: 'Oui|Yes' }); b.link(lend, slip, e); b.link(slip, end, e);
      b.link(known, elsewhere, { sides: ['s', 'n'], text: 'Non|No' }); b.link(elsewhere, order, { ...e, text: 'Oui|Yes' }); b.link(order, lend, { sides: ['n', 's'] }); b.link(elsewhere, suggest, { sides: ['w', 'e'], text: 'Non|No' }); b.link(suggest, look, { sides: ['n', 's'], pattern: 'dashed' });
      const key = b.zone(0, 630, W, 230, 'Légende, à copier pour vos propres étapes|Key, to copy for your own steps', 'gray');
      const legend = [['Début, fin|Start, end', { figure: 'terminator', fill: hues.green.note, stroke: hues.green.line, color: hues.green.ink }], ['Action|Action', { fill: hues.blue.zone, stroke: hues.blue.line, color: hues.blue.ink }], ['Question|Question', { shape: 'diamond', fill: hues.yellow.zone, stroke: hues.yellow.line, color: hues.yellow.ink }], ['Document|Document', { shape: 'rectangle', figure: 'document', fill: hues.purple.zone, stroke: hues.purple.line, color: hues.purple.ink }], ['Données|Data', { shape: 'rectangle', figure: 'cylinder', fill: hues.teal.zone, stroke: hues.teal.line, color: hues.teal.ink }], ['Attente|Wait', { figure: 'delay', fill: hues.orange.zone, stroke: hues.orange.line, color: hues.orange.ink }]];
      legend.forEach(([text, more], index) => b.shape(32 + index * 322, 702, 286, 130, text, { size: 20, bold: true, strokeWidth: 3, zone: key, ...more }));
    },
  },
  'carte-de-concepts': {
    name: 'Carte de concepts|Concept map',
    description: 'Relier des idées par des phrases courtes, pour montrer comment un sujet tient ensemble.|Connect ideas with short phrases to show how a topic holds together.',
    category: 'diagrams', also: ['learning', 'ideas', 'research'],
    time: [20, 40], people: [1, 6],
    keywords: 'conceptuelle relations liens notions schéma comprendre synthèse réseau|relationships links knowledge network understand summarize diagram',
    draw(b) {
      const W = 1880;
      b.header(W, 'Carte de concepts|Concept map', 'Chaque flèche se lit comme une phrase : « les abeilles fécondent les fleurs ». Si la phrase est bancale, changez le mot sur la flèche.|Each arrow reads like a sentence: “bees pollinate flowers”. If the sentence sounds wrong, change the word on the arrow.');
      const idea = (x, y, text, hue, w = 280, h = 110) => b.shape(x, y, w, h, text, { shape: 'ellipse', fill: hues[hue].note, stroke: strong(hue), strokeWidth: 3, color: hues[hue].ink, size: 24, bold: true });
      const bees = idea(780, 0, 'Abeilles|Bees', 'yellow', 320, 130), flowers = idea(200, 260, 'Fleurs|Flowers', 'pink'), honey = idea(1400, 260, 'Miel|Honey', 'orange'), hive = idea(800, 330, 'Ruche|Hive', 'gray'), fruit = idea(0, 620, 'Fruits|Fruit', 'green'), seeds = idea(460, 620, 'Graines|Seeds', 'teal'), people = idea(960, 700, 'Humains|People', 'blue'), pesticide = idea(1420, 620, 'Pesticides|Pesticides', 'purple');
      const say = (from, to, text, more) => b.link(from, to, { route: 'straight', text, width: 3, ...more });
      say(bees, flowers, 'fécondent|pollinate'); say(bees, honey, 'produisent|make'); say(bees, hive, 'vivent dans|live in'); say(flowers, fruit, 'deviennent|become'); say(flowers, seeds, 'donnent|produce'); say(honey, people, 'nourrit|feeds'); say(people, pesticide, 'répandent|spread'); say(hive, people, 'protégée par|protected by');
      const y = 860;
      const zone = b.zone(0, y, W, 252, 'Idées à relier|Ideas to connect', 'gray');
      b.notes(zone, 28, y + 72, ['La sécheresse|Drought', 'Le marché|The market', 'Les papillons|Butterflies', '', '', '', '', '', ''], 'gray', 9, 204);
    },
  },
  'cercles-croises': {
    name: 'Cercles croisés (Venn)|Venn diagram',
    description: 'Comparer trois sujets : ce qui est propre à chacun, ce qu’ils partagent à deux et ce que tous ont en commun.|Compare three topics: what is unique to each, what pairs share and what they all have in common.',
    category: 'diagrams', also: ['learning', 'strategy'],
    time: [15, 30], people: [1, 8],
    keywords: 'venn ensembles intersection comparaison points communs différences|venn sets intersection comparison similarities differences overlap',
    draw(b) {
      const W = 1700, H = 1300;
      b.header(W, 'Cercles croisés|Venn diagram', 'Commencez par les bords, ce qui n’appartient qu’à un seul. Le centre vient en dernier : souvent, il surprend.|Start with the edges, what belongs to only one. The center comes last: it is often a surprise.');
      const board = b.zone(0, 0, W, H, 'Trouver sa place|Finding your place', 'gray', { fill: '#ffffff' });
      const [cx, r] = [W / 2, 390];
      // Teintes pâles, posées l’une sur l’autre : les zones communes se dessinent par leurs contours.
      for (const [x, y, hue] of [[cx, 470, 'blue'], [cx - 230, 850, 'pink'], [cx + 230, 850, 'green']]) b.shape(x - r, y - r, 2 * r, 2 * r, '', { shape: 'ellipse', fill: `${hues[hue].note}80`, stroke: strong(hue), strokeWidth: 4, zone: board });
      const label = (x, y, text, hue) => b.band(x - 150, y, 300, 52, text, hue, { zone: board, size: 22 });
      label(cx, 130, 'Ce que j’aime faire|What I enjoy', 'blue'); label(cx - 390, 1110, 'Ce que je sais faire|What I am good at', 'pink'); label(cx + 390, 1110, 'Ce dont on a besoin|What people need', 'green');
      const put = (x, y, text, hue) => b.note(x - 72, y - 72, text, hue, { zone: board, w: 144, h: 144 });
      put(cx - 90, 280, 'Raconter des histoires|Telling stories', 'blue'); put(cx + 90, 280, '', 'blue');
      put(cx - 490, 850, 'Tenir un budget|Managing a budget', 'pink'); put(cx - 420, 1020, '', 'pink'); put(cx + 490, 850, 'Être bien accueilli|Being welcomed', 'green'); put(cx + 420, 1020, '', 'green');
      put(cx - 240, 600, '', 'purple'); put(cx + 240, 600, 'Animer un atelier|Running a workshop', 'teal'); put(cx, 962, '', 'orange'); put(cx, 710, 'Ma place ?|My place?', 'yellow');
    },
  },
  'diagramme-de-sequence': {
    name: 'Diagramme de séquence|Sequence diagram',
    description: 'Montrer qui parle à qui, et dans quel ordre, quand une personne ou un système demande quelque chose.|Show who talks to whom, and in what order, when a person or a system asks for something.',
    category: 'diagrams', also: ['product', 'services'],
    time: [30, 45], people: [1, 5],
    keywords: 'échanges messages système api technique interactions lignes de vie|messages system api technical interactions lifelines calls',
    draw(b) {
      const W = 1880, H = 1060;
      b.header(W, 'Diagramme de séquence|Sequence diagram', 'Lisez de haut en bas : le temps descend. Trait plein pour une demande, pointillé pour une réponse.|Read from top to bottom: time flows down. Solid line for a request, dashed line for a reply.');
      const board = b.zone(0, 0, W, H, 'Payer la cantine en ligne|Paying for school meals online', 'gray', { fill: '#ffffff' });
      const xs = [220, 700, 1180, 1660], actors = [['Parent|Parent', 'orange'], ['Site|Website', 'blue'], ['Banque|Bank', 'purple'], ['Cantine|Cafeteria', 'green']];
      xs.forEach((x, index) => b.line(x, 148, x, H - 40, { color: '#8b9aa6', width: 3, pattern: 'dashed', zone: board, layer: 1 }));
      actors.forEach(([text, hue], index) => b.band(xs[index] - 130, 76, 260, 72, text, hue, { zone: board }));
      const active = (index, from, to) => b.shape(xs[index] - 12, from, 24, to - from, '', { shape: 'rectangle', fill: hues[actors[index][1]].note, stroke: strong(actors[index][1]), zone: board });
      active(0, 190, 960); active(1, 220, 920); active(2, 400, 640); active(3, 670, 800);
      const steps = [[0, 1, 'Choisit les repas|Chooses the meals', false], [1, 0, 'Affiche le total|Shows the total', true], [1, 2, 'Demande le paiement|Requests payment', false], [2, 0, 'Demande de confirmer|Asks for confirmation', false], [2, 1, 'Paiement accepté|Payment accepted', true], [1, 3, 'Inscrit l’enfant|Signs the child up', false], [3, 1, 'Place réservée|Spot reserved', true], [1, 0, 'Envoie le reçu|Sends the receipt', true]];
      steps.forEach(([from, to, text, reply], index) => {
        const y = 240 + index * 90, way = Math.sign(to - from), start = xs[from] + way * 14, stop = xs[to] - way * 14;
        const middle = from === 2 && to === 0 ? 460 : (from === 1 && to === 3) ? 940 : (start + stop) / 2;
        b.line(start, y, stop, y, { color: ink, width: 4, end: 'arrow', ...(reply && { pattern: 'dashed' }), zone: board, layer: 1 });
        b.shape(middle - 160, y - 46, 320, 38, text, { fill: '#ffffff', size: 20, bold: true, zone: board });
      });
      const notes = b.zone(0, H + 32, W, 252, 'Et si cela échoue ?|And if it fails?', 'pink');
      ['La banque refuse : garder le panier|The bank declines: keep the basket', 'La cantine est pleine : prévenir avant de payer|The cafeteria is full: say so before payment', ''].forEach((text, index) => b.note(24 + index * 616, H + 104, text, 'pink', { zone: notes, w: 600, h: 156 }));
    },
  },
  'modele-de-donnees': {
    name: 'Modèle de données|Data model',
    description: 'Décrire les informations que l’on garde et les liens entre elles, avec des mots compris de tous.|Describe the information you keep and how it connects, in words everyone understands.',
    category: 'diagrams', also: ['product'],
    time: [45, 60], people: [1, 5],
    keywords: 'base de données entité association tables champs relations schéma mcd|database entity relationship erd tables fields schema',
    draw(b) {
      const W = 1880;
      b.header(W, 'Modèle de données|Data model', 'Une table par chose que l’on compte ou que l’on suit. Sur la liaison, dites combien : une personne a plusieurs emprunts.|One table per thing you count or track. On the connection, say how many: one person has many loans.');
      const entity = (x, y, title, hue, rows) => b.table(x, y, [200, 200], [60, ...rows.map(() => 52)], [[title, ''], ...rows], { hue, size: 20, merges: [{ row: 0, column: 0, rows: 1, columns: 2 }] });
      const person = entity(0, 0, 'Personne|Person', 'blue', [['numéro|number', 'clé|key'], ['nom|name', 'texte|text'], ['courriel|email', 'texte|text'], ['inscrite le|joined on', 'date|date']]);
      const loan = entity(740, 0, 'Emprunt|Loan', 'purple', [['numéro|number', 'clé|key'], ['personne|person', 'lien|link'], ['exemplaire|copy', 'lien|link'], ['rendu le|returned on', 'date|date']]);
      const copy = entity(1480, 0, 'Exemplaire|Copy', 'teal', [['code-barres|barcode', 'clé|key'], ['livre|book', 'lien|link'], ['état|condition', 'liste|list'], ['', '']]);
      const book = entity(1480, 480, 'Livre|Book', 'green', [['ISBN', 'clé|key'], ['titre|title', 'texte|text'], ['auteur|author', 'lien|link'], ['année|year', 'nombre|number']]);
      const author = entity(740, 480, 'Auteur|Author', 'orange', [['numéro|number', 'clé|key'], ['nom|name', 'texte|text'], ['pays|country', 'texte|text'], ['', '']]);
      const tie = (from, to, text, sides) => b.link(from, to, { text, sides, width: 4, end: 'arrow', tips: [undefined, 'diamond'] });
      tie(person, loan, 'a plusieurs|has many', ['e', 'w']); tie(copy, loan, 'sort dans|goes out in', ['w', 'e']); tie(book, copy, 'existe en|exists as', ['n', 's']); tie(author, book, 'a écrit|wrote', ['e', 'w']);
      const ask = b.zone(0, 480, 600, 268, 'À décider ensemble|To decide together', 'yellow');
      ['Combien de temps garder un emprunt rendu ?|How long do we keep a returned loan?', 'Qui peut voir les emprunts ?|Who can see the loans?'].forEach((text, index) => b.note(24 + index * 282, 552, text, 'yellow', { zone: ask, w: 270, h: 180 }));
      b.box(0, 790, W, 80, 'Ne gardez que ce qui sert : chaque champ sur une personne doit avoir une raison et une date d’effacement.|Keep only what is useful: every field about a person needs a reason and a deletion date.', 'gray', { size: 22, bold: true });
    },
  },
  'schema-architecture': {
    name: 'Schéma d’architecture|System architecture diagram',
    description: 'Montrer sur une page les utilisateurs, les applications, les données et ce qui circule entre eux.|Show users, applications, data and what flows between them on a single page.',
    category: 'diagrams', also: ['product', 'project'],
    time: [45, 60], people: [1, 6],
    keywords: 'informatique système applications réseau serveur nuage technique flux|it system applications network server cloud technical data flow',
    draw(b) {
      const W = 1960;
      b.header(W, 'Schéma d’architecture|System architecture diagram', 'Une seule question par schéma. Écrivez sur chaque flèche ce qui circule, pas la technologie qui le transporte.|One question per diagram. On each arrow, write what flows, not the technology that carries it.');
      const zones = [['Les utilisateurs|Users', 'orange', 0, 400], ['Ce qu’ils voient|What they see', 'blue', 440, 480], ['Ce qui travaille derrière|What works behind', 'purple', 960, 480], ['Les données|Data', 'teal', 1480, 480]].map(([title, hue, x, w]) => b.zone(x, 0, w, 820, title, hue));
      const part = (index, x, y, w, h, text, hue, more) => b.shape(x, y, w, h, text, { stroke: strong(hue), strokeWidth: 3, color: hues[hue].ink, size: 22, bold: true, zone: zones[index], ...more });
      const citizen = part(0, 80, 130, 240, 120, 'Habitant|Resident', 'orange', { shape: 'ellipse' }), agent = part(0, 80, 580, 240, 120, 'Agent|Staff', 'orange', { shape: 'ellipse' });
      const site = part(1, 560, 120, 240, 140, 'Site public|Public website', 'blue'), desk = part(1, 560, 570, 240, 140, 'Outil des agents|Staff tool', 'blue');
      const service = part(2, 1080, 340, 240, 140, 'Service des demandes|Request service', 'purple'), mail = part(2, 1080, 620, 240, 120, 'Envoi des messages|Message sender', 'purple');
      const base = part(3, 1600, 310, 240, 200, 'Demandes|Requests', 'teal', { shape: 'rectangle', figure: 'cylinder' }), files = part(3, 1600, 90, 240, 160, 'Documents|Documents', 'teal', { shape: 'rectangle', figure: 'documents' }), backup = part(3, 1600, 610, 240, 160, 'Sauvegarde|Backup', 'teal', { shape: 'rectangle', figure: 'cylinder' });
      const e = { sides: ['e', 'w'], width: 4 };
      b.link(citizen, site, { ...e, text: 'demande|request' }); b.link(agent, desk, { ...e, text: 'décision|decision' }); b.link(site, service, e); b.link(desk, service, e);
      b.link(service, base, { ...e, text: 'état|status' }); b.link(service, files, { ...e, sides: ['n', 'w'] }); b.link(service, mail, { sides: ['s', 'n'], width: 4, text: 'réponse|reply' }); b.link(base, backup, { sides: ['s', 'n'], width: 4, pattern: 'dashed' });
      b.table(0, 852, [500, 730, 730], [56, 76, 76, 76], [['Point à surveiller|What to watch', 'Que se passe-t-il s’il tombe ?|What happens if it goes down?', 'Ce que nous prévoyons|What we have planned'], ['Service des demandes|Request service', 'Plus aucune demande n’arrive|No requests come in', 'Une page d’attente et un numéro|A holding page and a phone number'], ['Envoi des messages|Message sender', 'Les réponses attendent|Replies are held up', ''], ['', '', '']], { hue: 'gray', size: 20, firstBold: true });
    },
  },
  'frise-chronologique': {
    name: 'Frise chronologique|Timeline',
    description: 'Raconter une histoire dans l’ordre : un service, une ville, un projet ou une vie.|Tell a story in order: a department, a town, a project or a life.',
    category: 'diagrams', also: ['learning', 'project'],
    time: [20, 45], people: [1, 10],
    keywords: 'histoire dates chronologie événements périodes ligne du temps|history dates chronology events periods milestones',
    draw(b) {
      const W = 2000, H = 860;
      b.header(W, 'Frise chronologique|Timeline', 'Gardez les faits au-dessus de la ligne et leurs effets en dessous. Laissez des vides : ils racontent aussi quelque chose.|Keep facts above the line and their effects below. Leave gaps: they tell a story too.');
      const board = b.zone(0, 0, W, H, 'L’histoire de notre bibliothèque|The story of our library', 'gray', { fill: '#ffffff' });
      const periods = [['Les débuts|The beginnings', 'yellow', 40, 600], ['La croissance|Growth', 'blue', 640, 680], ['Le renouveau|Renewal', 'green', 1320, 640]];
      periods.forEach(([text, hue, x, w]) => b.shape(x, 400, w, 64, text, { shape: 'rectangle', fill: strong(hue), color: '#ffffff', size: 24, bold: true, zone: board }));
      const events = [[80, '1952', 'yellow', 'Une salle prêtée par l’école|A room lent by the school', '200 livres donnés|200 donated books'], [400, '1968', 'yellow', 'Première bibliothécaire|First librarian', 'Ouverte trois jours par semaine|Open three days a week'], [720, '1985', 'blue', 'Un bâtiment neuf|A new building', 'Trois fois plus de lecteurs|Three times more readers'], [1040, '2001', 'blue', 'Premiers ordinateurs|First computers', 'Des cours chaque samedi|Classes every Saturday'], [1360, '2020', 'green', 'Prêts à emporter|Takeaway loans', 'Un casier jour et nuit|A locker open day and night'], [1680, 'Demain|Tomorrow', 'green', '', '']];
      for (const [x, date, hue, fact, effect] of events) {
        b.shape(x, 84, 240, 44, date, { fill: hues[hue].note, color: hues[hue].ink, size: 22, bold: true, zone: board });
        b.note(x, 140, fact, hue, { zone: board, w: 240, h: 180 }); b.line(x + 120, 324, x + 120, 396, { color: strong(hue), width: 4, end: 'arrow', zone: board });
        b.line(x + 120, 468, x + 120, 536, { color: strong(hue), width: 4, end: 'arrow', zone: board }); b.note(x, 540, effect, 'gray', { zone: board, w: 240, h: 180 });
      }
      b.text(40, 760, W - 80, 'Pour ajouter une date, copiez une colonne entière : la date, le fait, l’effet et leurs flèches.|To add a date, copy a whole column: the date, the fact, the effect and their arrows.', { size: 20, zone: board });
    },
  },
};
