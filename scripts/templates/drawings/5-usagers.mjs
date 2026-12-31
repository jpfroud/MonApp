import { hues, ink } from '../kit.mjs';

/** Un visage dans un rond : la bouche va de -1 (triste) à 1 (content). */
function face(b, x, y, mood, zone) {
  const [fill, stroke] = mood > 0 ? ['#d7f0db', hues.green.line] : mood < 0 ? ['#f9d3e0', hues.pink.line] : ['#fff2a8', hues.yellow.ink];
  const head = b.shape(x - 28, y - 28, 56, 56, '', { shape: 'ellipse', fill, stroke, strokeWidth: 3, zone });
  for (const dx of [-9, 9]) b.shape(x + dx - 3, y - 11, 6, 6, '', { shape: 'ellipse', fill: stroke, zone });
  b.line(x - 13, y + 11 - 3 * mood, x + 13, y + 11 - 3 * mood, { color: stroke, zone, layer: 1, bend: 0.32 * mood });
  return head;
}

export default {
  'parcours-usager': {
    name: ['Parcours usager', 'User journey'],
    description: ['Suivre une personne du premier besoin à la réponse : ce qu’elle fait, ce qu’elle ressent, ce qui la gêne.', 'Follow a person from first need to final answer: what they do, how they feel, what gets in the way.'],
    category: 'research', also: ['services', 'design-thinking'],
    time: 90, people: [3, 8],
    keywords: ['customer journey carte d’expérience client citoyen démarche émotion irritants', 'customer journey map experience citizen emotions pain points'],
    draw(b) {
      const label = 200, step = 344, W = label + 5 * step + 40;
      b.header(W, ['Parcours usager', 'User journey'], ['Choisissez une personne et une situation précises. Remplissez ligne par ligne, avec ce que vous avez entendu ou observé.', 'Choose one specific person and situation. Fill in row by row, with what you have heard or observed.']);
      const steps = [['Avoir un besoin', 'Has a need'], ['Se renseigner', 'Looks for information'], ['Faire la demande', 'Makes the request'], ['Attendre', 'Waits'], ['Recevoir la réponse', 'Gets an answer']];
      const rows = [184, 184, 184, 184, 184];
      const zone = b.zone(0, 0, W, 172 + 5 * 184 + 24, ['Du premier besoin à la réponse', 'From first need to answer'], 'purple');
      steps.forEach((text, index) => b.shape(20 + label + index * step + 6, 72, step - 12, 80, text, { shape: 'block-arrow', figure: 'arrow-tag', fill: hues.purple.line, color: '#ffffff', size: 20, bold: true, zone }));
      const names = [['Ce que fait la personne', 'What the person does'], ['Où, et avec qui', 'Where, and with whom'], ['Ce qu’elle ressent', 'How the person feels'], ['Ce qui la gêne', 'What gets in the way'], ['Nos idées', 'Our ideas']];
      const y = 172;
      b.table(20, y, [label, ...Array(5).fill(step)], rows, names.map(name => [name, '', '', '', '', '']), { header: false, size: 20, zone });
      const hints = { 0: ['Une action, avec un verbe', 'An action, with a verb'], 1: ['Guichet, site, téléphone', 'Front desk, website, phone'], 3: ['Un doute, une attente', 'A doubt, a delay'], 4: ['Comment pourrions-nous…', 'How might we…'] };
      const colors = { 0: 'blue', 1: 'teal', 3: 'pink', 4: 'green' };
      for (const row of [0, 1, 3, 4]) for (let index = 0; index < 5; index += 1) for (const second of [0, 1]) {
        b.note(20 + label + index * step + 14 + second * 162, y + row * 184 + 15, index || second ? '' : hints[row], colors[row], { zone, w: 154, h: 154 });
      }
      const mood = [0, 1, -1, -1, 1], heights = [92, 48, 124, 140, 44];
      const faces = mood.map((value, index) => face(b, 20 + label + index * step + step / 2, y + 2 * 184 + heights[index], value, zone));
      faces.slice(1).forEach((head, index) => b.link(faces[index], head, { route: 'curve', end: 'none', width: 4, color: hues.purple.line }));
    },
  },
  'carte-empathie': {
    name: ['Carte d’empathie', 'Empathy map'],
    description: ['Se mettre à la place d’une personne : ce qu’elle dit, pense, fait et ressent.', 'Put yourself in someone’s place: what they say, think, do and feel.'],
    category: 'research', also: ['services', 'design-thinking'],
    time: [30, 45], people: [3, 8],
    keywords: ['empathie usager dit pense fait ressent entretien écoute besoins', 'empathy user says thinks does feels interview listening needs'],
    draw(b) {
      const w = 784, middle = 296, W = 2 * w + middle + 48;
      b.header(W, ['Carte d’empathie', 'Empathy map'], ['Une seule personne à la fois. Partez d’un entretien ou d’une observation, et gardez ses mots.', 'One person at a time. Start from an interview or an observation, and keep their own words.']);
      const parts = [[['Ce qu’elle dit', 'What they say'], 'blue', ['Une phrase entendue, telle quelle', 'A sentence you heard, word for word']], [['Ce qu’elle pense', 'What they think'], 'purple', ['Ce qu’elle n’ose pas dire', 'What they don’t dare say']], [['Ce qu’elle fait', 'What they do'], 'teal', ['Un geste, un détour, une astuce', 'A gesture, a detour, a trick']], [['Ce qu’elle ressent', 'How they feel'], 'orange', ['Une émotion, et ce qui la cause', 'An emotion, and what causes it']],
        [['Ce qui lui complique la vie', 'What makes life harder'], 'pink', ['Un obstacle, une crainte', 'An obstacle, a worry']], [['Ce dont elle a besoin', 'What they need'], 'green', ['Ce qui l’aiderait vraiment', 'What would really help']]];
      const made = parts.map(([title, hue, hint], index) => b.grid(index % 2 * (w + middle + 48), Math.floor(index / 2) * 285, 4, title, hue, [hint, '', '', '']));
      const left = w + 24, center = left + middle / 2;
      const person = b.zone(left, 0, middle, made.at(-1).bottom, ['La personne', 'The person'], 'gray');
      const on = { zone: person };
      b.shape(center - 100, 84, 200, 200, '', { shape: 'ellipse', fill: '#ffffff', stroke: ink, strokeWidth: 4, ...on });
      b.shape(center - 36, 116, 72, 72, '', { shape: 'ellipse', fill: hues.gray.line, ...on });
      b.shape(center - 60, 198, 120, 56, '', { shape: 'rounded-rectangle', fill: hues.gray.line, ...on });
      b.text(left + 20, 304, middle - 40, ['Prénom', 'First name'], { size: 28, bold: true, align: 'center', zone: person });
      b.text(left + 20, 352, middle - 40, ['Âge, métier, situation', 'Age, job, situation'], { size: 20, align: 'center', zone: person });
      b.text(left + 20, 440, middle - 40, ['Ce qui l’amène', 'Why they come to us'], { size: 20, bold: true, zone: person });
      b.note(left + 20, 476, ['La démarche, le moment, le lieu', 'The request, the moment, the place'], 'gray', { zone: person, w: middle - 40, h: made.at(-1).bottom - 496 });
    },
  },
  persona: {
    name: ['Persona', 'Persona'],
    description: ['Le portrait d’un usager type, nourri par des entretiens, pour décider en pensant à lui.', 'A portrait of a typical user, based on interviews, to keep in mind when deciding.'],
    category: 'research', also: ['services', 'design-thinking'],
    time: 45, people: [2, 6],
    keywords: ['profil usager portrait type fiche utilisateur client besoins', 'profile user portrait archetype customer needs'],
    draw(b) {
      const W = 1760;
      b.header(W, ['Persona', 'Persona'], ['Un personnage inventé, mais des besoins réels : appuyez chaque ligne sur au moins deux entretiens.', 'A made-up character with real needs: back up each line with at least two interviews.']);
      const card = b.zone(0, 0, 520, 933, ['Qui est-ce ?', 'Who is it?'], 'teal');
      const on = { zone: card };
      b.shape(140, 76, 240, 240, '', { shape: 'ellipse', fill: hues.teal.note, stroke: hues.teal.line, strokeWidth: 4, ...on });
      b.shape(216, 114, 88, 88, '', { shape: 'ellipse', fill: hues.teal.line, ...on });
      b.shape(188, 212, 144, 72, '', { shape: 'rounded-rectangle', fill: hues.teal.line, ...on });
      b.text(32, 336, 456, ['Un prénom, un âge', 'A first name, an age'], { size: 30, bold: true, align: 'center', zone: card });
      [[['Sa situation', 'Situation'], ['Métier, famille, lieu de vie', 'Job, family, where they live']], [['Son lien avec nous', 'Link with us'], ['Première demande ? Habitué ?', 'First request? Regular visitor?']], [['Comment nous joindre', 'How they reach us'], ['Au guichet, par téléphone, en ligne', 'Front desk, phone, online']]].forEach(([label, hint], index) => {
        b.text(32, 408 + index * 78, 456, label, { size: 20, bold: true, color: hues.teal.ink, zone: card });
        b.text(32, 438 + index * 78, 456, hint, { size: 20, zone: card });
      });
      const quote = b.note(32, 662, ['« Une phrase qui lui ressemble »', '“A sentence that sounds like them”'], 'teal', { zone: card, w: 456, h: 239 });
      const parts = [[['Ce qui compte pour cette personne', 'What matters to this person'], 'green', ['Obtenir une réponse sans se déplacer', 'Get an answer without traveling']], [['Ce qui la décourage', 'What puts them off'], 'pink', ['Un courrier difficile à comprendre', 'A letter that is hard to understand']], [['Ses habitudes', 'Habits'], 'blue', ['Demande de l’aide à un proche', 'Asks a relative for help']]];
      parts.forEach(([title, hue, hint], index) => {
        const x = 552 + (index % 2) * 616, y = Math.floor(index / 2) * 480;
        b.grid(x, y, 3, title, hue, [hint, '', '', '', '', '']);
      });
      const traits = b.zone(1168, 480, 592, 453, ['En un coup d’œil', 'At a glance'], 'gray');
      [[['À l’aise avec le numérique', 'Comfortable with digital tools'], 0.35], [['Connaît nos démarches', 'Knows our procedures'], 0.2], [['A du temps', 'Has time'], 0.6], [['Peut se déplacer', 'Can travel'], 0.75]].forEach(([label, share], index) => {
        const y = 480 + 76 + index * 92;
        b.text(1200, y, 528, label, { size: 20, zone: traits });
        b.line(1204, y + 52, 1724, y + 52, { color: '#b9c6d1', width: 6, zone: traits, layer: 1 });
        b.shape(1204 + 520 * share - 15, y + 37, 30, 30, '', { shape: 'ellipse', fill: hues.teal.line, zone: traits });
      });
      return quote;
    },
  },
  'coulisses-service': {
    name: ['Les coulisses d’un service', 'Service blueprint'],
    description: ['Ce que l’usager voit, ce que font les agents en coulisse et les outils qui tiennent le tout.', 'What the public sees, what staff do behind the scenes, and the tools that hold it together.'],
    category: 'research', also: ['services', 'design-thinking', 'project'],
    time: [90, 120], people: [4, 10],
    keywords: ['service blueprint plan de service coulisses agents guichet back office parcours', 'service blueprint backstage frontstage staff back office journey'],
    draw(b) {
      const label = 220, step = 340, W = label + 5 * step + 40;
      b.header(W, ['Les coulisses d’un service', 'Service blueprint'], ['Décrivez d’abord le chemin de l’usager. Descendez ensuite, étape par étape, jusqu’à ce qui rend ce chemin possible.', 'Describe the path people follow first. Then go down, step by step, to what makes that path possible.']);
      const rows = [172, 172, 172, 172, 172];
      const names = [['Ce que l’usager reçoit ou voit', 'What people receive or see'], ['Ce que fait l’usager', 'What people do'], ['Les agents en contact', 'Staff in contact'], ['Les agents en coulisse', 'Staff behind the scenes'], ['Outils et partenaires', 'Tools and partners']];
      const colors = ['yellow', 'blue', 'teal', 'purple', 'gray'];
      const hints = [['Un courriel, un reçu', 'An email, a receipt'], ['Remplit le formulaire', 'Fills in the form'], ['Répond aux questions', 'Answers questions'], ['Contrôle le dossier', 'Checks the case'], ['Logiciel de suivi', 'Tracking software']];
      const zone = b.zone(0, 0, W, 72 + 76 + 5 * 172 + 2 * 44 + 24, ['Étape par étape', 'Step by step'], 'gray');
      const heads = [['Découvrir', 'Discover'], ['Demander', 'Request'], ['Échanger', 'Exchange'], ['Recevoir', 'Receive'], ['Après', 'Afterwards']];
      heads.forEach((text, index) => b.shape(20 + label + index * step + 6, 72, step - 12, 60, text, { fill: hues.blue.line, color: '#ffffff', size: 22, bold: true, zone }));
      let y = 148;
      const bands = [[0, 1], [2], [3, 4]];
      const marks = [['Ligne de contact : ici, l’usager rencontre un agent', 'Contact line: this is where people meet staff'], ['Ligne de visibilité : au-dessous, l’usager ne voit rien', 'Visibility line: below it, people see nothing']];
      bands.forEach((band, index) => {
        b.table(20, y, [label, ...Array(5).fill(step)], band.map(row => rows[row]), band.map(row => [names[row], '', '', '', '', '']), { header: false, size: 20, zone });
        band.forEach((row, rank) => heads.forEach((_, column) => b.note(20 + label + column * step + 20, y + rank * 172 + 16, column === 1 ? hints[row] : '', colors[row], { zone, w: 300, h: 140 })));
        y += band.length * 172;
        if (index === 2) return;
        b.line(20, y + 40, W - 20, y + 40, { color: hues.pink.line, width: 4, pattern: 'dashed', zone, layer: 1 });
        b.text(28, y + 6, W - 56, marks[index], { size: 18, bold: true, color: hues.pink.ink, zone });
        y += 44;
      });
      const next = zone.h + 32;
      const weak = b.zone(0, next, 964, 268, ['Où cela coince', 'Where it gets stuck'], 'pink');
      b.notes(weak, 28, next + 72, [['Une attente, une double saisie', 'A delay, typing things twice'], '', '', ''], 'pink');
      const better = b.zone(996, next, 964, 268, ['Ce que nous améliorons d’abord', 'What we improve first'], 'green');
      b.notes(better, 1024, next + 72, [['Un changement visible par l’usager', 'A change people will notice'], '', '', ''], 'green');
    },
  },
};
