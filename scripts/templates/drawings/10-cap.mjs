import { hues, ink, strong } from '../kit.mjs';

export default {
  pestel: {
    name: 'Analyse PESTEL|PESTEL analysis',
    description: 'Six familles d’évolutions extérieures à surveiller avant de fixer une stratégie ou de lancer un projet long.|Six families of outside trends to watch before setting a strategy or starting a long project.',
    category: 'strategy', also: ['project'],
    time: [60, 90], people: [3, 10],
    keywords: 'politique économique social technologique environnement légal contexte tendances veille|political economic social technological environmental legal context trends scan',
    draw(b) {
      const W = 1880;
      b.header(W, 'Analyse PESTEL|PESTEL analysis', 'Ce que vous ne contrôlez pas, mais qui vous touchera. Notez des faits datés, puis marquez les trois qui comptent le plus.|What is outside your control but will still affect you. Write dated facts, then mark the three that matter most.');
      const parts = [['P', 'Politique|Political', 'purple', 'Élections locales au printemps|Local elections in the spring'], ['E', 'Économique|Economic', 'blue', 'Coût de l’énergie en hausse|Rising energy costs'], ['S', 'Social|Social', 'pink', 'Une population plus âgée|An aging population'], ['T', 'Technologique|Technological', 'teal', 'Le mobile avant l’ordinateur|Phones before computers'], ['E', 'Écologique|Environmental', 'green', 'Des étés plus chauds|Hotter summers'], ['L', 'Légal|Legal', 'orange', 'Nouvelle règle d’accessibilité|New accessibility rule']];
      parts.forEach(([letter, title, hue, hint], index) => {
        const w = 605, x = index % 3 * (w + 32.5), y = Math.floor(index / 3) * 492;
        const zone = b.zone(x, y, w, 468, title, hue);
        b.band(x + w - 92, y + 12, 76, 60, letter, hue, { size: 36, zone });
        b.notes(zone, x + 26, y + 88, [hint, '', '', '', '', ''], hue, 3, 188);
      });
      b.table(0, 984, [760, 560, 560], [56, 72, 72, 72], [['Les trois évolutions qui comptent le plus|The three trends that matter most', 'Ce qu’elles changent pour nous|What they change for us', 'Ce que nous faisons dès maintenant|What we do now'], ['', '', ''], ['', '', ''], ['', '', '']], { hue: 'gray', size: 20 });
    },
  },
  'cinq-forces': {
    name: 'Les cinq forces d’un secteur|Five forces of an industry',
    description: 'Mesurer la pression des concurrents, des clients, des fournisseurs, des nouveaux venus et des solutions de remplacement.|Gauge the pressure from rivals, customers, suppliers, newcomers and substitutes.',
    category: 'strategy',
    time: [60, 90], people: [2, 8],
    keywords: 'porter concurrence marché secteur pouvoir négociation entrants substituts|porter competition market industry bargaining power entrants substitutes',
    draw(b) {
      const W = 1960, H = 1220;
      b.header(W, 'Les cinq forces d’un secteur|Five forces of an industry', 'Pour chaque force : qui, avec quel pouvoir, et cela augmente-t-il ? Notez la pression de 1 (faible) à 5 (forte).|For each force: who, with how much power, and is it growing? Rate the pressure from 1 (low) to 5 (high).');
      const place = [['Nouveaux venus|Newcomers', 'orange', 680, 0, 'Une plateforme venue d’un autre métier|A platform from another trade'], ['Fournisseurs|Suppliers', 'purple', 0, 420, 'Un seul fabricant de la pièce clé|Only one maker of the key part'], ['Concurrents actuels|Current rivals', 'pink', 680, 420, 'Trois acteurs, des prix proches|Three players, similar prices'], ['Clients|Customers', 'blue', 1360, 420, 'Ils comparent en deux minutes|They compare in two minutes'], ['Solutions de remplacement|Substitutes', 'green', 680, 840, 'Louer au lieu d’acheter|Renting instead of buying']];
      const made = place.map(([title, hue, x, y, hint]) => {
        const zone = b.zone(x, y, 600, 380, title, hue);
        b.notes(zone, x + 24, y + 72, [hint, '', ''], hue, 3, 192);
        b.text(x + 24, y + 270, 200, 'Pression|Pressure', { size: 20, bold: true, color: hues[hue].ink, zone });
        for (let mark = 1; mark <= 5; mark += 1) b.shape(x + 24 + (mark - 1) * 112, y + 306, 104, 50, String(mark), { fill: mark <= 3 && hue === 'pink' ? strong(hue) : '#ffffff', stroke: hues[hue].line, color: mark <= 3 && hue === 'pink' ? '#ffffff' : hues[hue].ink, size: 22, bold: true, zone });
        return zone;
      });
      for (const index of [0, 1, 3, 4]) b.link(made[index], made[2], { route: 'straight', color: strong(place[index][1]), width: 9 });
      b.box(0, 40, 600, 300, 'Pression forte partout ? Cherchez un terrain où elle baisse : un public oublié, un service en plus, une alliance.|High pressure everywhere? Look for ground where it drops: an overlooked audience, an extra service, an alliance.', 'gray', { size: 24 });
      b.box(1360, 880, 600, 300, 'Notre conclusion : la force qui pèse le plus, et ce que nous en faisons.|Our conclusion: the force that weighs most, and what we do about it.', 'yellow', { size: 24 });
    },
  },
  'vision-mission-valeurs': {
    name: 'Vision, mission, valeurs|Vision, mission, values',
    description: 'Dire en une page où l’on va, à quoi l’on sert et comment on se conduit, avec des mots que l’équipe reprendra.|Say on one page where you are going, what you are for and how you behave, in words the team will actually use.',
    category: 'strategy', also: ['teams'],
    time: [90, 120], people: [4, 15],
    keywords: 'raison d’être cap identité principes pyramide culture maison|purpose direction identity principles pyramid culture house',
    draw(b) {
      const W = 1784;
      b.header(W, 'Vision, mission, valeurs|Vision, mission, values', 'Si une autre équipe peut signer la même phrase, elle est trop vague. Commencez par des exemples vécus.|If another team could sign the same sentence, it is too vague. Start from things that really happened.');
      const house = b.zone(0, 0, 1160, 1140, 'Notre maison|Our house', 'gray');
      const on = { zone: house };
      b.shape(40, 70, 1080, 330, 'Vision : où serons-nous dans cinq ans ?|Vision: where will we be in five years?', { shape: 'triangle', fill: hues.purple.line, color: '#ffffff', size: 24, bold: true, ...on });
      b.band(70, 420, 1020, 64, 'Mission : à quoi servons-nous, et pour qui ?|Mission: what are we for, and for whom?', 'blue', on);
      b.shape(70, 492, 1020, 120, 'Nous aidons les habitants à faire leurs démarches sans se déplacer|We help residents get things done without having to travel', { stroke: hues.blue.line, size: 24, ...on });
      const values = [['Clarté|Clarity', 'Nous écrivons comme nous parlons|We write the way we speak', 'teal'], ['Entraide|Support', 'Personne ne reste seul avec un problème|Nobody is left alone with a problem', 'green'], ['Audace|Boldness', 'Nous essayons avant de dire non|We try before we say no', 'orange']];
      values.forEach(([title, text, hue], index) => { const x = 70 + index * 346; b.band(x, 640, 328, 60, title, hue, on); b.note(x, 708, text, hue, { zone: house, w: 328, h: 230 }); });
      b.band(40, 966, 1080, 60, 'Au quotidien : ce que l’on nous verra faire|Day to day: what people will see us do', 'gray', on);
      b.shape(40, 1034, 1080, 80, 'Répondre en deux jours, même pour dire « pas encore »|Reply within two days, even to say “not yet”', { stroke: hues.gray.line, size: 22, ...on });
      const side = [['Nos meilleurs moments|Our best moments', 'yellow', 'Un jour où nous étions fiers|A day we were proud of'], ['Les mots à éviter|Words to avoid', 'pink', 'Excellence, synergie, innovant…|Excellence, synergy, innovative…']];
      side.forEach(([title, hue, hint], index) => b.grid(1192, index * 695, 3, title, hue, [hint, ...Array(index ? 5 : 8).fill('')]));
    },
  },
  'theorie-du-changement': {
    name: 'Du moyen à l’effet|Theory of change',
    description: 'Relier ce que l’on investit, ce que l’on fait et ce que cela change vraiment, avec les hypothèses à vérifier.|Link what you invest, what you do and what really changes, along with the assumptions to check.',
    category: 'strategy', also: ['project', 'services'],
    time: [60, 120], people: [3, 10],
    keywords: 'théorie du changement chaîne de résultats impact effets évaluation politique publique|logic model results chain impact outcomes evaluation public policy',
    draw(b) {
      const W = 2000, step = 404;
      b.header(W, 'Du moyen à l’effet|Theory of change', 'Commencez à droite, par le changement voulu, et remontez en demandant : « que faut-il pour cela ? ».|Start on the right with the change you want, and work back asking: “what would that take?”');
      const columns = [['Nos moyens|What we invest', 'gray', ['Deux animateurs|Two facilitators', 'Un local prêté|A borrowed room', '']], ['Nos actions|What we do', 'blue', ['Un atelier par semaine|One workshop a week', 'Un prêt d’ordinateurs|Computer lending', '']], ['Résultats directs|Direct results', 'teal', ['120 personnes formées|120 people trained', '40 ordinateurs prêtés|40 computers lent', '']], ['Effets|Effects', 'green', ['Elles font leurs démarches seules|They manage on their own', '', '']], ['Le changement|The change', 'purple', ['Plus personne n’est exclu du numérique|Nobody is left out of digital life', '', '']]];
      const zones = columns.map(([title, hue, notes], index) => {
        const x = index * step;
        const zone = b.zone(x, 0, 384, 700, title, hue);
        notes.forEach((text, rank) => b.note(x + 24, 80 + rank * 200, text, hue, { zone, w: 336, h: 180 }));
        return zone;
      });
      for (let index = 1; index < 5; index += 1) {
        b.box((index - 1) * step + 214, 764, 360, 150, index === 3 ? 'Si elles s’exercent chez elles entre deux ateliers|If they practice at home between workshops' : index === 1 ? 'Si les animateurs restent toute l’année|If the facilitators stay all year' : 'Notre hypothèse : si…|Our assumption: if…', 'yellow', { size: 22 });
        b.shape((index - 1) * step + 366, 712, 56, 44, '', { shape: 'triangle', fill: hues.yellow.line });
      }
      b.table(0, 946, [700, 500, 400, 400], [56, 72, 72, 72], [['Comment saurons-nous que cela marche ?|How will we know it works?', 'Où trouver l’information|Where to find the data', 'Aujourd’hui|Today', 'Notre but|Our target'], ['Part des personnes autonomes après trois mois|Share of people who manage alone after three months', 'Un appel de cinq minutes|A five-minute call', '20 %|20%', '60 %|60%'], ['', '', '', ''], ['', '', '', '']], { hue: 'gray', size: 20 });
      return zones;
    },
  },
  'matrice-croissance': {
    name: 'Matrice de croissance|Growth matrix',
    description: 'Quatre façons de grandir, selon que l’on change ce que l’on propose ou ceux à qui on le propose.|Four ways to grow, depending on whether you change what you offer or who you offer it to.',
    category: 'strategy', also: ['product'],
    time: [45, 60], people: [2, 8],
    keywords: 'ansoff développement marché offre nouveaux publics diversification risque|ansoff market development offering new audiences diversification risk',
    draw(b) {
      const W = 1800;
      b.header(W, 'Matrice de croissance|Growth matrix', 'Le risque augmente vers le haut et vers la droite. Remplissez d’abord la case en bas à gauche : c’est souvent la plus négligée.|Risk grows upward and to the right. Fill the bottom-left square first: it is often the most neglected.');
      const x0 = 220, w = 774, h = 470;
      const cells = [['Aller vers d’autres publics|Reach new audiences', 'blue', 'La même offre, ailleurs ou pour d’autres|The same offer, elsewhere or for others', 'Ouvrir aux communes voisines|Open to nearby towns'], ['Inventer autre chose|Create something new', 'pink', 'Le pari le plus risqué|The riskiest bet', 'Une école de cuisine|A cooking school'], ['Mieux servir ceux d’aujourd’hui|Serve today’s audience better', 'green', 'Le moins risqué : fidéliser, simplifier|Lowest risk: keep people, make it simpler', 'Commander en deux clics|Order in two clicks'], ['Proposer du nouveau|Offer something new', 'orange', 'Ils vous font déjà confiance|They already trust you', 'Un panier de saison livré|A seasonal basket, delivered']];
      cells.forEach(([title, hue, hint, example], index) => {
        const x = x0 + index % 2 * (w + 32), y = Math.floor(index / 2) * (h + 32);
        const zone = b.zone(x, y, w, h, title, hue);
        b.text(x + 24, y + 60, w - 48, hint, { size: 20, color: hues[hue].ink, zone });
        b.notes(zone, x + 24, y + 100, [example, '', '', '', '', '', ''].slice(0, 7), hue, 4, 184);
      });
      b.band(0, 0, 196, h, 'Nouveaux publics|New audiences', 'gray', { size: 24 });
      b.band(0, h + 32, 196, h, 'Publics actuels|Current audience', 'gray', { size: 24 });
      b.band(x0, 2 * h + 64, w, 64, 'Ce que nous proposons déjà|What we already offer', 'gray');
      b.band(x0 + w + 32, 2 * h + 64, w, 64, 'Une offre nouvelle|A new offer', 'gray');
    },
  },
  'modele-activite': {
    name: 'Une activité en une page|A business on one page',
    description: 'Comment l’activité tourne : ce qu’il faut, ce que l’on fait, ce que cela apporte, à qui, et d’où vient l’argent.|How the business runs: what it takes, what you do, what it brings, to whom, and where the money comes from.',
    category: 'strategy', also: ['product'],
    time: [60, 90], people: [2, 8],
    keywords: 'modèle économique entreprise association offre revenus coûts partenaires création|business model startup nonprofit offering revenue costs partners launch',
    draw(b) {
      const W = 1984;
      b.header(W, 'Une activité en une page|A business on one page', 'Lisez de gauche à droite : ce qui entre, ce que l’on fait, ce qui en sort et pour qui. L’argent se compte en dessous.|Read from left to right: what goes in, what you do, what comes out and for whom. The money is counted below.');
      const flow = [['Ce qu’il nous faut|What we need', 'gray', ['Un four, un local|An oven, a shop', 'Deux boulangers|Two bakers', 'Le moulin voisin|The local mill', '', '', '']], ['Ce que nous faisons|What we do', 'blue', ['Pétrir chaque nuit|Knead every night', 'Livrer à vélo|Deliver by bike', '', '', '', '']], ['Ce que cela apporte|What it brings', 'yellow', ['Du bon pain à cinq minutes|Good bread five minutes away', 'Un lieu où se croiser|A place to meet', '', '', '', '']], ['Pour qui|For whom', 'green', ['Les familles du quartier|Local families', 'Les cantines|School cafeterias', '', '', '', '']]];
      const made = flow.map(([title, hue, notes], index) => b.grid(index * 528, 0, 2, title, hue, notes));
      for (let index = 0; index < 3; index += 1) b.shape(index * 528 + 416, 330, 96, 84, '', { shape: 'block-arrow', fill: ink });
      const y = made[0].bottom + 32;
      const how = b.zone(0, y, W, 252, 'Comment on nous trouve, et pourquoi on revient|How people find us, and why they come back', 'purple');
      b.notes(how, 28, y + 72, ['L’odeur dans la rue|The smell in the street', 'La carte de fidélité|The loyalty card', '', '', '', '', '', '', '', ''], 'purple');
      const money = [['Ce qui coûte|What it costs', 'pink', ['Loyer, farine, salaires|Rent, flour, wages', 'Le four, sur sept ans|The oven, over seven years', '', '', '']], ['Ce qui rapporte|What it earns', 'teal', ['Ventes en boutique|Shop sales', 'Abonnement des cantines|Cafeteria contracts', '', '', '']]];
      money.forEach(([title, hue, notes], index) => {
        const x = index * 1008;
        const zone = b.zone(x, y + 284, 976, 252, title, hue);
        b.notes(zone, x + 20, y + 356, notes, hue);
      });
    },
  },
  'aujourd-hui-demain': {
    name: 'D’aujourd’hui à demain|From today to tomorrow',
    description: 'Décrire la situation présente et celle que l’on vise, puis les marches qui mènent de l’une à l’autre.|Describe where you stand and where you want to be, then the steps that lead from one to the other.',
    category: 'strategy', also: ['project', 'solving'],
    time: [45, 90], people: [3, 12],
    keywords: 'analyse d’écart état cible transformation marches escalier transition|gap analysis target state transformation steps staircase transition',
    draw(b) {
      const W = 1960, H = 1000;
      b.header(W, 'D’aujourd’hui à demain|From today to tomorrow', 'Soyez concret des deux côtés : une journée ordinaire aujourd’hui, la même dans un an. Puis montez marche par marche.|Be concrete on both sides: an ordinary day today, the same day a year from now. Then climb one step at a time.');
      const path = b.zone(0, 0, W, H, 'Notre chemin|Our path', 'gray', { fill: '#ffffff' });
      const on = { zone: path };
      b.band(32, 480, 400, 60, 'Aujourd’hui|Today', 'orange', on);
      ['On ressaisit chaque dossier|Every file is typed in twice', '', '', ''].forEach((text, index) => b.note(32 + index % 2 * 204, 556 + Math.floor(index / 2) * 204, text, 'orange', { zone: path, w: 196, h: 190 }));
      const steps = ['Un formulaire unique|One single form', 'Un essai avec deux services|A trial with two teams', 'L’ancien outil s’arrête|The old tool is switched off'];
      steps.forEach((text, index) => {
        const x = 480 + index * 344, top = 640 - index * 160;
        b.shape(x, top, 344, H - 32 - top, '', { shape: 'rectangle', fill: ['#dfeafc', '#cfe4fb', '#b7d4f7'][index], stroke: '#ffffff', ...on });
        b.badge(x + 20, top + 20, index + 1, 'blue', path);
        b.text(x + 76, top + 28, 250, ['Dans un mois|In one month', 'Dans trois mois|In three months', 'Dans six mois|In six months'][index], { size: 22, bold: true, color: hues.blue.ink, zone: path });
        b.note(x + 20, top + 84, text, 'yellow', { zone: path, w: 304, h: 150 });
      });
      b.band(1528, 72, 400, 60, 'Dans un an|In one year', 'green', on);
      ['Un dossier se remplit une seule fois|Each file is filled in only once', '', '', ''].forEach((text, index) => b.note(1528 + index % 2 * 204, 148 + Math.floor(index / 2) * 204, text, 'green', { zone: path, w: 196, h: 190 }));
      b.shape(1660, 580, 136, 130, '', { shape: 'star', fill: '#ffd23f', stroke: '#e8a400', ...on });
      b.text(1528, 730, 400, 'Comment le fêterons-nous ?|How will we celebrate?', { size: 22, bold: true, color: ink, align: 'center', zone: path });
      const keys = [['Ce qui nous aidera|What will help', 'teal', 'Une direction qui y croit|Leaders who believe in it'], ['Ce qui nous freinera|What will slow us down', 'pink', 'La peur de perdre ses repères|Fear of losing what is familiar']];
      keys.forEach(([title, hue, hint], index) => { const x = index * 996, zone = b.zone(x, H + 32, 964, 252, title, hue); b.notes(zone, x + 14, H + 104, [hint, '', '', '', ''], hue); });
    },
  },
  'carte-concurrence': {
    name: 'Carte de positionnement|Positioning map',
    description: 'Placer votre offre et celles des autres sur deux axes qui comptent pour le public, et repérer l’espace libre.|Place your offer and others on two axes that matter to people, and spot the open space.',
    category: 'strategy', also: ['product'],
    time: [30, 45], people: [2, 8],
    keywords: 'concurrents marché perception axes comparaison différence benchmark|competitors market perception axes comparison difference benchmark',
    draw(b) {
      const W = 1900, side = 1080;
      b.header(W, 'Carte de positionnement|Positioning map', 'Choisissez deux critères qui font vraiment choisir. S’ils vont toujours ensemble, comme prix et qualité, changez-en un.|Pick two criteria that really drive the choice. If they always go together, like price and quality, change one.');
      const map = b.zone(0, 0, 1240, side, 'Vu par le public|As people see it', 'blue', { fill: '#ffffff' });
      const [cx, cy] = [620, 570];
      b.line(70, cy, 1170, cy, { color: ink, width: 4, start: 'arrow', end: 'arrow', zone: map });
      b.line(cx, 130, cx, 1010, { color: ink, width: 4, start: 'arrow', end: 'arrow', zone: map });
      const pole = (x, y, w, text) => b.shape(x, y, w, 44, text, { fill: '#e6edf4', size: 20, bold: true, zone: map });
      pole(cx - 130, 78, 260, 'Sur mesure|Tailor-made'); pole(cx - 130, 1022, 260, 'Standard|Standard'); pole(24, cy - 60, 200, 'Se fait seul|Self-service'); pole(1016, cy - 60, 200, 'Accompagné|Guided');
      const dot = (x, y, size, text, hue, more) => b.shape(x, y, size, size, text, { shape: 'ellipse', fill: hues[hue].note, stroke: strong(hue), strokeWidth: 3, color: hues[hue].ink, size: 20, bold: true, zone: map, ...more });
      dot(230, 720, 190, 'Offre A|Offer A', 'gray'); dot(420, 640, 160, 'Offre B|Offer B', 'gray'); dot(840, 690, 210, 'Offre C|Offer C', 'gray'); dot(900, 220, 170, 'Nous|Us', 'green');
      b.shape(170, 170, 340, 270, 'Espace libre ?|Open space?', { shape: 'ellipse', fill: '#ffffff', stroke: hues.purple.line, strokeWidth: 4, color: hues.purple.ink, size: 24, bold: true, zone: map });
      const y = b.grid(1272, 0, 3, 'Offres à placer|Offers to place', 'gray', ['Un concurrent direct|A direct rival', 'Ne rien faire du tout|Doing nothing at all', '', '', '', '']).bottom + 32;
      const learn = b.zone(1272, y, 592, side - y, 'Ce que la carte nous dit|What the map tells us', 'purple');
      ['Où sont-ils tous ? Pourquoi ?|Where is everyone? Why?', 'L’espace libre l’est-il pour une bonne raison ?|Is the open space empty for a good reason?', 'Vers où voulons-nous bouger ?|Which way do we want to move?'].forEach((text, index) => b.note(1296, y + 72 + index * 170, text, 'purple', { zone: learn, w: 544, h: 150 }));
    },
  },
  'arbre-objectifs': {
    name: 'Arbre des objectifs|Goal tree',
    description: 'Descendre du but aux objectifs, puis aux actions, pour vérifier que chaque action sert à quelque chose.|Work down from the aim to objectives and then actions, to check that every action serves a purpose.',
    category: 'strategy', also: ['project', 'diagrams', 'planning'],
    time: [45, 60], people: [2, 8],
    keywords: 'arborescence déclinaison pourquoi comment buts actions hiérarchie|goal hierarchy breakdown why how aims actions cascade',
    draw(b) {
      const W = 1960;
      b.header(W, 'Arbre des objectifs|Goal tree', 'En descendant, on répond à « comment ? ». En remontant, à « pourquoi ? ». Une action sans branche est peut-être inutile.|Going down answers “how?”. Going up answers “why?”. An action with no branch may not be needed.');
      const root = b.node(620, 0, 720, 'Notre but : redonner envie de venir à la bibliothèque|Our aim: make people want to come back to the library', undefined, { h: 120, fill: ink, stroke: ink, size: 28, bold: true });
      root.textColor = '#ffffff';
      const goals = [['Ouvrir quand les gens sont libres|Open when people are free', ['Ouvrir le dimanche|Open on Sundays', 'Un casier de retrait|Pick-up lockers', '']], ['Donner une raison de rester|Give a reason to stay', ['Un coin café|A coffee corner', 'Des tables calmes|Quiet tables', '']], ['Faire savoir ce qui existe|Let people know what we have', ['Une vitrine par mois|A new display every month', 'Un mot dans les écoles|A note to schools', '']]];
      goals.forEach(([text, actions], index) => {
        const x = index * 670;
        const goal = b.node(x + 80, 250, 460, text, root, { h: 100, size: 24, bold: true });
        actions.forEach((action, rank) => b.node(x + rank * 210, 480, 196, action || 'Et aussi…|And also…', goal, { h: 130, size: 20 }));
      });
      b.colorBranches();
      const zone = b.zone(0, 680, W, 260, 'Questions pour vérifier l’arbre|Questions to check the tree', 'yellow');
      ['Si nous faisons tout cela, le but est-il atteint ?|If we do all this, will we reach the aim?', 'Quelle action sert deux objectifs ?|Which action serves two objectives?', 'Laquelle peut-on abandonner sans dommage ?|Which one could we drop without harm?'].forEach((text, index) => b.note(24 + index * 642, 752, text, 'yellow', { zone, w: 628, h: 164 }));
    },
  },
};
