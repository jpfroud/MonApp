import { blank, hues, ink, strong } from '../kit.mjs';

export default {
  'je-sais-j-apprends': {
    name: 'Je sais, je me demande, j’ai appris|Know, wonder, learned',
    description: 'Ouvrir une formation par ce que chacun sait déjà, et la fermer par ce qu’il emporte.|Open a training session with what people already know, and close it with what they take away.',
    category: 'learning', also: ['meetings', 'connecting'],
    time: [15, 30], people: [2, 20],
    keywords: 'kwl prérequis questions formation cours bilan apprentissage animer|kwl prior knowledge questions class lesson takeaways teaching',
    draw(b) {
      const W = 1904;
      b.header(W, 'Je sais, je me demande, j’ai appris|Know, wonder, learned', 'Remplissez les deux premières colonnes avant de commencer. Gardez la troisième pour la fin, et répondez aux questions restées ouvertes.|Fill in the first two columns before you start. Keep the third for the end, and answer the questions still open.');
      b.band(0, 0, 420, 90, 'Notre sujet|Our topic', 'gray'); b.shape(440, 0, W - 440, 90, 'Composter chez soi|Composting at home', { stroke: hues.gray.line, size: 28, bold: true });
      const made = [['Avant : je crois savoir|Before: I think I know', 'blue', ['Cela réduit la poubelle|It cuts down on trash', 'Il faut un jardin ?|You need a garden?']], ['Avant : je me demande|Before: I wonder', 'orange', ['Est-ce que cela sent mauvais ?|Does it smell?', 'Que faire en hiver ?|What about winter?']], ['Après : j’ai appris|After: I learned', 'green', ['Un balcon suffit|A balcony is enough']]].map(([title, hue, notes], index) => b.grid(index * 656, 122, 3, title, hue, [...notes, ...Array(9 - notes.length).fill('')]));
      const y = made[0].bottom + 32, zone = b.zone(0, y, W, 236, 'Ce que je fais dès demain|What I will do tomorrow', 'purple');
      ['Un seau avec couvercle sous l’évier|A bucket with a lid under the sink', '', ''].forEach((text, index) => b.note(24 + index * 624, y + 72, text, 'purple', { zone, w: 608, h: 140 }));
    },
  },
  'seance-de-formation': {
    name: 'Séance de formation|Training session plan',
    description: 'Construire une séance qui fait pratiquer : l’objectif, le rythme, les exercices et la preuve que c’est acquis.|Build a session that gets people practicing: the goal, the pace, the exercises and proof that it stuck.',
    category: 'learning', also: ['meetings', 'planning'],
    time: [45, 60], people: [1, 4],
    keywords: 'cours pédagogie objectifs scénario leçon atelier enseignant formateur|lesson plan teaching objectives curriculum class trainer instructor',
    draw(b) {
      const W = 1960;
      b.header(W, 'Séance de formation|Training session plan', 'Écrivez ce que les participants sauront faire, avec un verbe que l’on peut voir. « Comprendre » ne se voit pas, « remplir » oui.|Write what participants will be able to do, with a verb you can see. You cannot see “understand”, but you can see “fill in”.');
      b.band(0, 0, 520, 110, 'À la fin, chacun saura…|By the end, everyone will be able to…', 'purple', { size: 22 });
      b.shape(540, 0, W - 540, 110, 'remplir une demande d’aide complète en moins de dix minutes|fill in a complete support request in under ten minutes', { stroke: hues.purple.line, strokeWidth: 3, size: 26, bold: true });
      const parts = [['Accrocher|Hook', '10 min', 'yellow', 'Une demande refusée : pourquoi ?|A rejected request: why?', 'Cherchent l’erreur à deux|Look for the mistake in pairs'], ['Montrer|Show', '15 min', 'blue', 'Je remplis en pensant tout haut|I fill one in, thinking aloud', 'Notent les trois pièges|Note the three traps'], ['Ensemble|Together', '20 min', 'teal', 'Je pose les questions|I ask the questions', 'Remplissent un cas simple|Fill in a simple case'], ['Seul|Alone', '20 min', 'green', 'J’observe, je n’aide qu’à la demande|I watch and help only if asked', 'Remplissent un cas réel|Fill in a real case'], ['Vérifier|Check', '10 min', 'orange', 'Je corrige avec eux|I review it with them', 'Expliquent à leur voisin|Explain it to a neighbor']];
      b.text(0, 226, 160, 'Ce que je fais|What I do', { size: 22, bold: true }); b.text(0, 416, 160, 'Ce qu’ils font|What they do', { size: 22, bold: true }); b.text(0, 606, 160, 'Matériel|Materials', { size: 22, bold: true });
      parts.forEach(([title, minutes, hue, mine, theirs], index) => {
        const x = 176 + index * 358, w = 352, zone = b.zone(x, 142, w, 616, title, hue);
        b.shape(x + w - 108, 152, 94, 40, minutes, { fill: strong(hue), color: '#ffffff', size: 18, bold: true, zone });
        [mine, theirs, ''].forEach((text, rank) => b.note(x + 16, 212 + rank * 182, text, hue, { zone, w: w - 32, h: 168 }));
      });
      b.table(0, 790, [660, 650, 650], [56, 76, 76], [['La preuve que c’est acquis|Proof that it stuck', 'Si c’est trop facile…|If it is too easy…', 'Si cela bloque…|If they get stuck…'], ['Huit dossiers complets sur dix|Eight complete files out of ten', 'Un cas avec deux enfants|A case with two children', 'Revenir à l’exemple commenté|Go back to the worked example'], ['', '', '']], { hue: 'gray', size: 20 });
    },
  },
  'carte-d-une-notion': {
    name: 'Carte d’une notion|Concept card',
    description: 'Expliquer un mot difficile : ce que c’est, ce que ce n’est pas, des exemples et une image pour le retenir.|Explain a difficult word: what it is, what it is not, examples and an image to remember it by.',
    category: 'learning', also: ['research'],
    time: [10, 20], people: [1, 6],
    keywords: 'définition vocabulaire concept exemple contre-exemple glossaire comprendre|definition vocabulary concept example non-example glossary understand',
    draw(b) {
      const W = 1760, w = 868, h = 440;
      b.header(W, 'Carte d’une notion|Concept card', 'Écrivez d’abord sans dictionnaire. Le contre-exemple est la case la plus utile : il montre où s’arrête la notion.|Write without a dictionary first. The non-example is the most useful box: it shows where the concept ends.');
      const parts = [['C’est…|It is…', 'blue', ['Une aide que l’on ne rembourse pas|Money you do not pay back', '']], ['On le reconnaît à…|You can tell by…', 'purple', ['Un but précis à respecter|A specific purpose to respect', '']], ['Par exemple|For example', 'green', ['1 000 € pour isoler son toit|$1,000 to insulate a roof', '']], ['Mais pas…|But not…', 'pink', ['Un prêt sans intérêts|An interest-free loan', '']]];
      const card = b.zone(0, 0, W, 2 * h + 120, 'Notre carte|Our card', 'gray', { fill: '#ffffff' });
      parts.forEach(([title, hue, notes], index) => {
        const right = index % 2 === 1, lower = index > 1, x = right ? w + 4 : 24, y = 72 + (lower ? h + 16 : 0), side = w - 28;
        b.shape(x, y, side, h, '', { fill: hues[hue].zone, stroke: hues[hue].note, zone: card });
        b.text(x + 24, lower ? y + h - 56 : y + 20, side - 48, title, { size: 28, bold: true, color: hues[hue].ink, align: right ? 'right' : 'left', zone: card });
        notes.forEach((text, rank) => b.note(x + (right ? 200 : 24) + rank * 316, y + (lower ? 134 : 72), text, hue, { zone: card, w: 300, h: 226 }));
      });
      b.shape(W / 2 - 200, h + 80 - 105, 400, 210, 'Subvention|Grant', { shape: 'ellipse', fill: ink, stroke: '#ffffff', strokeWidth: 8, color: '#ffffff', size: 32, bold: true, zone: card });
      const y = 2 * h + 152, last = b.zone(0, y, W, 252, 'Pour s’en souvenir|To remember it', 'yellow');
      ['Une image : on m’offre la graine, à moi de la planter|An image: I am given the seed, it is up to me to plant it', 'Je l’explique à un enfant en une phrase…|I explain it to a child in one sentence…'].forEach((text, index) => b.note(24 + index * 864, y + 72, text, 'yellow', { zone: last, w: 848, h: 156 }));
    },
  },
  'parcours-apprentissage': {
    name: 'Parcours d’apprentissage|Learning path',
    description: 'Monter en compétence étape par étape : ce que l’on lit, ce que l’on pratique et ce qui prouve le progrès.|Build a skill step by step: what to read, what to practice and what proves progress.',
    category: 'learning', also: ['teams', 'planning'],
    time: [30, 45], people: [1, 3],
    keywords: 'plan de formation progression niveaux autoformation tutorat montée en compétence|development plan progression levels self-study mentoring upskilling',
    draw(b) {
      const W = 1960, H = 900;
      b.header(W, 'Parcours d’apprentissage|Learning path', 'Prévoyez plus de pratique que de lecture, et une personne à qui poser ses questions à chaque étape.|Plan for more practice than reading, and one person to turn to with questions at every stage.');
      const road = b.zone(0, 0, W, H, 'Devenir à l’aise à l’oral|Becoming a confident speaker', 'teal', { fill: '#f4fbfa' });
      const stops = [['Départ|Start', 'gray', 60, 640, 'Aujourd’hui : j’évite de parler|Today: I avoid speaking'], ['Étape 1|Stage 1', 'blue', 440, 470, 'Présenter deux minutes à l’équipe|Speak to the team for two minutes'], ['Étape 2|Stage 2', 'teal', 820, 590, 'Animer une réunion à quatre|Run a meeting of four'], ['Étape 3|Stage 3', 'orange', 1200, 360, 'Répondre à une question imprévue|Answer an unexpected question'], ['Arrivée|Finish', 'green', 1600, 240, 'Parler dix minutes devant cinquante personnes|Speak for ten minutes to fifty people']];
      const points = stops.map(([title, hue, x, y]) => b.shape(x - 10, y - 10, 150, 150, title, { shape: 'ellipse', fill: strong(hue), stroke: '#ffffff', strokeWidth: 5, color: '#ffffff', size: 18, bold: true, zone: road }));
      points.slice(1).forEach((point, index) => b.link(points[index], point, { route: 'curve', sides: ['e', 'w'], color: '#5b7083', width: 10, pattern: 'dashed', end: 'none' }));
      stops.forEach(([, hue, x, y, text], index) => b.note(x - 30, index % 2 || y > 580 ? y - 226 : y + 152, text, hue, { zone: road, w: 260, h: 200 }));
      b.shape(1760, 130, 110, 104, '', { shape: 'star', fill: '#ffd23f', stroke: '#e8a400', zone: road });
      b.table(0, H + 32, [260, 460, 520, 420, 300], [56, 72, 72, 72], [['Étape|Stage', 'Je découvre|I discover', 'Je pratique|I practice', 'La preuve|The proof', 'Qui m’aide|Who helps me'], ['1', 'Un podcast sur la voix|A podcast about voice', 'Trois répétitions, seul|Three rehearsals, alone', 'Deux minutes sans notes|Two minutes with no notes', ''], ['2', '', '', '', ''], ['3', '', '', '', '']], { hue: 'teal', size: 20, center: [0] });
    },
  },
};
