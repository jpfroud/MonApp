import { blank, hues, ink } from '../kit.mjs';

export default {
  'aime-appris-manque': {
    name: 'Aimé, appris, manqué, souhaité|Liked, learned, lacked, longed for',
    description: 'Quatre regards sur une période de travail, puis les trois décisions qui en sortent.|Four ways of looking back at a period of work, then the three decisions that come out of it.',
    category: 'reviewing', also: ['agile'],
    time: [45, 60], people: [4, 10],
    keywords: 'rétrospective 4l rétro itération équipe apprentissage|retrospective 4ls retro iteration team learning',
    draw(b) {
      const W = 1984;
      b.header(W, 'Aimé, appris, manqué, souhaité|Liked, learned, lacked, longed for', 'Deux minutes par colonne, en silence. Lisez ensuite tout haut, puis rapprochez les post-it qui se répondent.|Two quiet minutes per column. Then read aloud and move together the notes that echo each other.');
      const made = [['Aimé|Liked', 'green', 'Ce qui m’a donné de l’énergie|What gave me energy', 'La revue à deux le jeudi|Pair reviews on Thursdays'], ['Appris|Learned', 'blue', 'Ce que je sais maintenant faire|What I can do now', 'Demander l’avis des usagers plus tôt|Ask users for their views earlier'], ['Manqué|Lacked', 'pink', 'Ce qui nous a fait défaut|What we were missing', 'Un environnement d’essai stable|A stable test environment'], ['Souhaité|Longed for', 'purple', 'Ce que j’aimerais voir demain|What I would love to see next', 'Une journée sans réunion|A day without meetings']]
        .map(([title, hue, hint, example], index) => {
          const x = index * 528;
          b.box(x, 0, 400, 60, hint, hue, { size: 20 });
          return b.grid(x, 84, 2, title, hue, [example, '', '', '', '', '']);
        });
      b.actions(made[0].bottom + 40, W);
    },
  },
  'etoile-de-mer': {
    name: 'Bilan en étoile de mer|Starfish retrospective',
    description: 'Cinq branches pour nuancer : garder, faire plus, faire moins, arrêter et commencer.|Five arms for a finer picture: keep, do more, do less, stop and start.',
    category: 'reviewing', also: ['agile'],
    time: [45, 60], people: [4, 12],
    keywords: 'rétrospective étoile branches plus moins garder arrêter commencer rétro|retrospective star arms more less keep stop start retro',
    draw(b) {
      const W = 1900, H = 1240;
      b.header(W, 'Bilan en étoile de mer|Starfish retrospective', 'Entre « garder » et « arrêter », il y a des nuances. Placez vos post-it dans la bonne branche, puis choisissez une seule chose à changer.|There is a lot of ground between “keep” and “stop”. Place your notes in the right arm, then choose just one thing to change.');
      const sea = b.zone(0, 0, W, H, 'Nos façons de travailler|Our ways of working', 'teal', { fill: '#eef9f8' });
      const [cx, cy] = [W / 2, 640];
      const at = (angle, radius) => [cx + Math.sin(angle * Math.PI / 180) * radius, cy - Math.cos(angle * Math.PI / 180) * radius];
      for (const angle of [36, 108, 180, 252, 324]) { const [x, y] = at(angle, angle === 180 ? 570 : angle % 144 === 108 ? 450 : 620); b.line(cx, cy, x, y, { color: '#0e7a6f', width: 5, pattern: 'dashed', zone: sea }); }
      b.shape(cx - 130, cy - 124, 260, 248, 'Notre équipe|Our team', { shape: 'star', fill: '#ffb27a', stroke: '#c25700', color: '#5c2a00', size: 20, bold: true, zone: sea });
      const arms = [['Garder|Keep', 'green', cx, 80, 'Ce qui marche et que l’on protège|What works and is worth protecting'], ['Faire plus|Do more', 'blue', cx + 590, 330, 'Utile, mais trop rare|Useful, but too rare'], ['Commencer|Start', 'purple', cx + 400, 812, 'Une idée à essayer un mois|An idea to try for a month'], ['Arrêter|Stop', 'pink', cx - 400, 812, 'Ce qui n’aide plus personne|What no longer helps anyone'], ['Faire moins|Do less', 'orange', cx - 590, 330, 'Utile, mais trop lourd|Useful, but too heavy']];
      for (const [title, hue, x, y, hint] of arms) {
        b.band(x - 180, y, 360, 52, title, hue, { zone: sea });
        b.note(x - 180, y + 68, hint, hue, { zone: sea });
        b.note(x + 12, y + 68, '', hue, { zone: sea });
        if (y > 100) { b.note(x - 180, y + 248, '', hue, { zone: sea, h: 140 }); b.note(x + 12, y + 248, '', hue, { zone: sea, h: 140 }); }
      }
      b.band(0, H + 32, 520, 110, 'La seule chose que nous changeons|The one thing we change', 'teal', { size: 22 });
      b.shape(544, H + 32, W - 544, 110, 'À partir de lundi, nous…|From Monday, we…', { stroke: hues.teal.line, size: 24 });
    },
  },
  'joie-colere-tristesse': {
    name: 'Content, frustré, déçu|Glad, mad, sad',
    description: 'Parler de ce que l’on a ressenti avant de parler de ce que l’on a produit. Pour une période tendue ou intense.|Talk about how it felt before talking about what was delivered. For a tense or intense period.',
    category: 'reviewing', also: ['teams'],
    time: [45, 60], people: [4, 10],
    keywords: 'rétrospective émotions ressenti humeur équipe tension écoute|retrospective emotions feelings mood team tension listening',
    draw(b) {
      const W = 1856;
      b.header(W, 'Content, frustré, déçu|Glad, mad, sad', 'Parlez de vous, pas des autres : « j’ai été… quand… ». Personne ne répond ni ne se justifie pendant la lecture.|Speak for yourself, not for others: “I felt… when…”. Nobody replies or defends themselves while notes are read.');
      const faces = [['Content|Glad', 'green', 'J’ai été content quand nous avons fini à temps|I was glad when we finished on time', -0.45], ['Frustré|Mad', 'pink', 'J’ai été frustré quand le plan a changé trois fois|I was mad when the plan changed three times', 0], ['Déçu|Sad', 'blue', 'J’ai été déçu que l’essai n’ait pas eu lieu|I was sad that the trial did not happen', 0.45]];
      const made = faces.map(([title, hue, hint, smile], index) => {
        const x = index * 632 + 296;
        b.shape(x - 80, 0, 160, 160, '', { shape: 'ellipse', fill: hues[hue].note, stroke: hues[hue].line, strokeWidth: 5 });
        for (const side of [-28, 28]) b.shape(x + side - 8, 50, 16, 20, '', { shape: 'ellipse', fill: hues[hue].ink });
        b.line(x - 38, smile < 0 ? 100 : smile ? 118 : 108, x + 38, smile < 0 ? 100 : smile ? 118 : 108, { color: hues[hue].ink, width: 6, ...(smile && { bend: -smile }) });
        if (!smile) { b.line(x - 46, 30, x - 16, 42, { color: hues[hue].ink, width: 6 }); b.line(x + 46, 30, x + 16, 42, { color: hues[hue].ink, width: 6 }); }
        return b.grid(index * 632, 192, 3, title, hue, [hint, '', '', '', '', '', '', '', '']);
      });
      const y = made[0].bottom + 32;
      const wish = b.zone(0, y, W, 252, 'Ce dont nous avons besoin pour la suite|What we need going forward', 'yellow');
      ['Une demande claire, adressée à quelqu’un|A clear request, made to someone', '', ''].forEach((text, index) => b.note(24 + index * 610, y + 72, text, 'yellow', { zone: wish, w: 588, h: 156 }));
    },
  },
  'jardin-equipe': {
    name: 'Le jardin de l’équipe|The team garden',
    description: 'Ce qui fleurit, ce qui pousse, ce qui étouffe et ce que l’on plante : un bilan en images, sans vocabulaire de projet.|What is blooming, what is growing, what is choking and what to plant: a picture of the team, with no project jargon.',
    category: 'reviewing', also: ['connecting', 'teams'],
    time: [30, 45], people: [4, 12],
    keywords: 'rétrospective métaphore fleurs épines bourgeons graines mauvaises herbes|retrospective metaphor flowers thorns buds seeds weeds growth',
    draw(b) {
      const W = 1920, H = 1040;
      b.header(W, 'Le jardin de l’équipe|The team garden', 'Imaginez votre équipe comme un jardin. Commencez par les fleurs : on oublie souvent de les regarder.|Picture your team as a garden. Start with the flowers: we often forget to look at them.');
      const garden = b.zone(0, 0, W, H, 'Notre jardin ce trimestre|Our garden this quarter', 'green', { fill: '#eaf6fd', stroke: '#a9cdea' });
      const on = { zone: garden };
      b.shape(W - 180, 40, 120, 120, '', { shape: 'ellipse', fill: '#ffd23f', stroke: '#e8a400', ...on });
      b.shape(8, 420, W - 16, H - 428, '', { shape: 'rectangle', fill: '#d9efcf', stroke: '#d9efcf', ...on });
      b.shape(8, 700, W - 16, H - 708, '', { shape: 'rectangle', fill: '#d8bfa3', stroke: '#d8bfa3', ...on });
      const stem = (x, top, foot, color = '#2a7f3f') => b.line(x, foot, x, top, { color, width: 9, zone: garden, layer: 1 });
      // Une grande fleur, un bourgeon, des herbes folles.
      stem(230, 240, 460);
      for (let index = 0; index < 6; index += 1) { const angle = index * Math.PI / 3; b.shape(230 + Math.cos(angle) * 48 - 32, 210 + Math.sin(angle) * 48 - 32, 64, 64, '', { shape: 'ellipse', fill: '#f29abb', stroke: '#c2255c', ...on }); }
      b.shape(200, 180, 60, 60, '', { shape: 'ellipse', fill: '#ffd23f', stroke: '#e8a400', ...on });
      stem(860, 300, 460);
      b.shape(832, 230, 56, 84, '', { shape: 'ellipse', fill: '#e2d6f9', stroke: '#6f45c9', ...on });
      for (const [from, to, bend] of [[1440, 1390, -0.2], [1450, 1446, -0.08], [1460, 1510, 0.2], [1470, 1560, 0.25], [1430, 1340, -0.25]]) b.line(from, 460, to, 280, { color: '#7a6a2b', width: 8, zone: garden, layer: 1, bend });
      const beds = [['Les fleurs : ce qui va bien|Flowers: what is going well', 'pink', 40, 'Notre entraide|How we help each other'], ['Les bourgeons : ce qui promet|Buds: what looks promising', 'purple', 672, 'Le nouvel outil de suivi|The new tracking tool'], ['Les herbes folles : ce qui étouffe|Weeds: what is choking us', 'orange', 1304, 'Les tâches sans responsable|Tasks nobody owns']];
      for (const [title, hue, x, hint] of beds) {
        b.band(x, 460, 576, 52, title, hue, { size: 22, ...on });
        b.notes(garden, x + 12, 524, [hint, '', ''], hue);
      }
      b.band(40, 734, 1840, 52, 'Les graines : ce que nous plantons pour la prochaine saison|Seeds: what we plant for next season', 'green', { size: 22, ...on });
      ['Une idée, qui l’arrose et jusqu’à quand|An idea, who waters it and until when', '', '', ''].forEach((text, index) => b.note(40 + index * 464, 806, text, 'green', { zone: garden, w: 448, h: 200 }));
    },
  },
  'bilan-montgolfiere': {
    name: 'Bilan en montgolfière|Hot-air balloon retrospective',
    description: 'L’air chaud qui élève, les sacs de sable qui pèsent, le ciel bleu visé et l’orage à contourner.|The hot air that lifts you, the sandbags that weigh you down, the blue sky ahead and the storm to steer around.',
    category: 'reviewing', also: ['agile', 'project'],
    time: [45, 60], people: [4, 10],
    keywords: 'rétrospective ballon futur risques élan freins métaphore rétro|retrospective balloon future risks lift drag metaphor retro',
    draw(b) {
      const W = 1900, H = 1180;
      b.header(W, 'Bilan en montgolfière|Hot-air balloon retrospective', 'Vous êtes dans la nacelle. Regardez d’abord en arrière (air chaud, sable), puis devant (ciel bleu, orage).|You are in the basket. Look back first (hot air, sand), then ahead (blue sky, storm).');
      const sky = b.zone(0, 0, W, H, 'Notre vol|Our flight', 'blue', { fill: '#e6f3fd', stroke: '#a9cdea' });
      const on = { zone: sky };
      const cx = W / 2;
      b.shape(cx - 250, 70, 500, 540, '', { shape: 'ellipse', fill: '#ff9d6b', stroke: '#c25700', strokeWidth: 4, ...on });
      b.shape(cx - 150, 70, 300, 540, '', { shape: 'ellipse', fill: '#ffd9a0', stroke: '#c25700', strokeWidth: 3, ...on });
      b.shape(cx - 50, 70, 100, 540, '', { shape: 'ellipse', fill: '#ff9d6b', stroke: '#c25700', strokeWidth: 3, ...on });
      for (const side of [-1, 1]) b.line(cx + side * 130, 560, cx + side * 84, 740, { color: '#6b4a2b', width: 5, zone: sky, layer: 1 });
      b.shape(cx - 110, 740, 220, 130, 'Notre équipe|Our team', { shape: 'rounded-rectangle', fill: '#8a4b20', stroke: '#6b3814', color: '#ffffff', size: 24, bold: true, ...on });
      for (const [dx, dy] of [[-190, 760], [-176, 830], [130, 760], [146, 830]]) b.shape(cx + dx, dy, 48, 58, '', { shape: 'rounded-rectangle', fill: '#c9a878', stroke: '#8a6a3c', ...on });
      const cloud = (x, y, w, h, fill, stroke) => b.shape(x, y, w, h, '', { shape: 'ellipse', figure: 'cloud', fill, stroke, ...on });
      b.shape(1690, 56, 120, 120, '', { shape: 'ellipse', fill: '#ffd23f', stroke: '#e8a400', ...on });
      cloud(1600, 120, 170, 90, '#ffffff', '#8fb4d9');
      cloud(1560, 640, 260, 130, '#a99bc9', '#6f45c9');
      b.line(1700, 762, 1676, 806, { color: '#e8a400', width: 8, zone: sky, layer: 1 });
      const corner = (x, y, title, hue, hint) => { b.band(x, y, 552, 52, title, hue, { size: 22, ...on }); b.notes(sky, x, y + 68, [hint, '', ''], hue); };
      corner(40, 150, 'L’air chaud : ce qui nous élève|Hot air: what lifts us up', 'orange', 'Une victoire, un soutien|A win, some support');
      corner(1308, 230, 'Le ciel bleu : ce que nous visons|Blue sky: what we aim for', 'teal', 'Dans trois mois, nous…|In three months, we…');
      corner(40, 880, 'Le sable : ce qui nous alourdit|Sand: what weighs us down', 'gray', 'Une lenteur, un doublon|A delay, a duplicate');
      corner(1308, 830, 'L’orage : ce qui menace|Storm: what threatens us', 'purple', 'Un départ, une échéance|A departure, a deadline');
      b.band(cx - 300, 930, 600, 52, 'Le sac que nous lâchons|The sandbag we drop', 'pink', { size: 22, ...on });
      b.note(cx - 300, 998, 'Une seule chose, dès cette semaine|Just one thing, starting this week', 'pink', { zone: sky, w: 600, h: 140 });
    },
  },
  'frise-bilan': {
    name: 'Bilan en frise|Timeline retrospective',
    description: 'Reconstituer ensemble les moments marquants d’un projet et la courbe du moral, avant de chercher les leçons.|Rebuild the key moments of a project and the mood curve together, before looking for lessons.',
    category: 'reviewing', also: ['project'],
    time: [60, 90], people: [4, 14],
    keywords: 'rétrospective chronologie moments clés courbe humeur projet histoire|retrospective chronology key moments mood curve project story',
    draw(b) {
      const W = 2000, side = 200, step = 300;
      b.header(W, 'Bilan en frise|Timeline retrospective', 'Chacun se souvient d’un bout de l’histoire. Posez les faits dans l’ordre, tracez votre courbe, puis cherchez ce que les creux ont en commun.|Everyone remembers part of the story. Lay out the facts in order, draw your curve, then look for what the low points share.');
      const months = ['Le départ|The start', 'Mois 1|Month 1', 'Mois 2|Month 2', 'Mois 3|Month 3', 'Mois 4|Month 4', 'L’arrivée|The finish'];
      months.forEach((text, index) => b.shape(side + index * step, 0, step - 8, 72, text, { shape: 'block-arrow', figure: 'arrow-tag', fill: hues.blue.line, color: '#ffffff', size: 20, bold: true }));
      const facts = b.zone(0, 100, W, 460, 'Ce qui s’est passé|What happened', 'blue');
      const rows = [['Ce qui a marché|What worked', 'green', 172, ['Première version essayée|First version tested', '', 'Un renfort arrive|Extra help arrives', '', '', 'Ouverture au public|Open to the public']], ['Ce qui a coincé|What got stuck', 'pink', 364, ['', 'Un accès qui tarde|Access takes too long', '', 'Le besoin change|The need changes', '', '']]];
      for (const [title, hue, y, notes] of rows) {
        b.text(24, y + 56, 164, title, { size: 22, bold: true, color: hues[hue].ink, zone: facts });
        notes.forEach((text, index) => b.note(side + index * step + 60, y, text, hue, { zone: facts }));
      }
      const mood = b.zone(0, 592, W, 340, 'Notre moral|Our mood', 'yellow');
      b.text(24, 672, 164, 'Au plus haut|High', { size: 20, color: hues.yellow.ink, zone: mood });
      b.text(24, 876, 164, 'Au plus bas|Low', { size: 20, color: hues.yellow.ink, zone: mood });
      b.line(side, 782, W - 32, 782, { color: '#d9b200', width: 2, pattern: 'dashed', zone: mood });
      const curve = [[side + 60, 760], [side + 320, 690], [side + 620, 850], [side + 940, 880], [side + 1260, 760], [side + 1660, 670]];
      const dots = curve.map(([x, y]) => b.shape(x - 13, y - 13, 26, 26, '', { shape: 'ellipse', fill: '#c25700', zone: mood }));
      dots.slice(1).forEach((dot, index) => b.link(dots[index], dot, { color: '#c25700', width: 5, route: 'straight', end: 'none' }));
      const lessons = [['À refaire|Do again', 'green', 'Montrer tôt, même inachevé|Show early, even unfinished'], ['À changer|Do differently', 'orange', 'Demander les accès avant de commencer|Request access before starting'], ['À transmettre|Pass on', 'purple', 'Ce que la prochaine équipe doit savoir|What the next team should know']];
      lessons.forEach(([title, hue, hint], index) => {
        const w = 645, x = index * (w + 32.5);
        const zone = b.zone(x, 964, w, 268, title, hue);
        b.notes(zone, x + 46, 1036, [hint, '', ''], hue);
      });
    },
  },
  'bilan-fin-projet': {
    name: 'Leçons d’un projet|Project lessons learned',
    description: 'Clore un projet : résultats face aux promesses, ce que l’on garde, ce que l’on évitera, et à qui le dire.|Close a project: results against promises, what to keep, what to avoid, and who needs to know.',
    category: 'reviewing', also: ['project'],
    time: [60, 90], people: [4, 12],
    keywords: 'retour d’expérience rex clôture capitalisation post-mortem enseignements|lessons learned closure post-mortem takeaways debrief wrap-up',
    draw(b) {
      const W = 1960;
      b.header(W, 'Leçons d’un projet|Project lessons learned', 'Commencez par les faits : ce qui était promis, ce qui a été livré. Les leçons viennent ensuite, et chacune a un destinataire.|Start with the facts: what was promised, what was delivered. Lessons come next, and each one is addressed to someone.');
      const good = hues.green.note, middling = hues.yellow.note, poor = hues.pink.note;
      b.table(0, 0, [360, 520, 520, 220, 340], [60, 78, 78, 78, 78], [['', 'Ce qui était prévu|What was planned', 'Ce qui s’est passé|What happened', 'Résultat|Result', 'Pourquoi cet écart|Why the gap'], ['Service rendu|Service delivered', 'Une démarche en dix minutes|A ten-minute process', 'Douze minutes en moyenne|Twelve minutes on average', 'Presque|Nearly', 'Une étape de trop|One step too many'], ['Délai|Time', 'Ouvrir en septembre|Open in September', 'Ouvert en septembre|Opened in September', 'Tenu|Met', ''], ['Budget|Budget', '', '', '', ''], ['Équipe|Team', 'Trois personnes à mi-temps|Three people half-time', 'Deux, puis quatre|Two, then four', 'Manqué|Missed', '']],
        { hue: 'gray', size: 20, firstBold: true, center: [3], fills: { '1:3': middling, '2:3': good, '4:3': poor } });
      const y = 60 + 4 * 78 + 32;
      const keep = b.grid(0, y, 5, 'À garder la prochaine fois|Keep for next time', 'green', ['Un point court chaque lundi|A short check-in every Monday', 'Des essais avec de vrais usagers|Trials with real users', '', '', '', '', '', '', '', '']);
      b.grid(984, y, 5, 'À éviter la prochaine fois|Avoid next time', 'pink', ['Lancer sans avoir les accès|Starting without access', 'Décider par courriel|Deciding by email', '', '', '', '', '', '', '', '']);
      b.table(0, keep.bottom + 32, [820, 480, 400, 260], [56, 70, 70, 70], [['La leçon, en une phrase|The lesson, in one sentence', 'À qui elle servira|Who will use it', 'Où nous l’écrivons|Where we write it down', 'Qui s’en charge|Who does it'], ['Demander les accès six semaines avant|Request access six weeks ahead', 'Tous les chefs de projet|All project leads', 'Le guide des projets|The project guide', ''], ...blank(2, 4)], { hue: 'purple', size: 20 });
    },
  },
  'apres-incident': {
    name: 'Revue après incident|Post-incident review',
    description: 'Comprendre un incident sans chercher de coupable : la chronologie, les causes, ce qui a aidé et les suites.|Understand an incident without looking for someone to blame: timeline, causes, what helped and what comes next.',
    category: 'solving', also: ['reviewing', 'agile'],
    time: [45, 60], people: [3, 10],
    keywords: 'panne retour d’expérience chronologie sans reproche crise production|outage post-mortem blameless timeline crisis production',
    draw(b) {
      const W = 1840;
      b.header(W, 'Revue après incident|Post-incident review', 'Chacun a fait au mieux avec ce qu’il savait alors. Cherchez ce qui a rendu l’erreur possible, pas qui l’a faite.|Everyone did their best with what they knew at the time. Look for what made the mistake possible, not for who made it.');
      const facts = [['Effet pour les usagers|Impact on users', 'Le formulaire refusait les envois|The form rejected submissions', 'pink'], ['Durée|Duration', '1 h 40|1 h 40 min', 'orange'], ['Personnes touchées|People affected', 'Environ 300|About 300', 'purple'], ['Comment on l’a su|How we found out', 'Un appel à l’accueil|A call to the front desk', 'blue']];
      facts.forEach(([label, value, hue], index) => { const x = index * 468; b.band(x, 0, 436, 52, label, hue, { size: 20 }); b.box(x, 60, 436, 88, value, hue, { size: 22, bold: true }); });
      const zone = b.zone(0, 180, W, 440, 'Ce qui s’est passé, dans l’ordre|What happened, in order', 'gray');
      b.line(40, 404, W - 40, 404, { color: ink, width: 6, end: 'arrow', zone });
      const events = [['9 h 05|9:05', 'Mise à jour installée|Update installed', 'blue'], ['9 h 20|9:20', 'Premier appel d’un usager|First call from a user', 'pink'], ['9 h 45|9:45', 'Cause supposée, à tort|Wrong cause suspected', 'orange'], ['10 h 10|10:10', 'Cause trouvée|Cause found', 'yellow'], ['10 h 30|10:30', 'Retour à la version d’avant|Back to the previous version', 'green'], ['10 h 45|10:45', 'Service vérifié|Service checked', 'green']];
      events.forEach(([time, text, hue], index) => {
        const x = 60 + index * 296, above = index % 2 === 0;
        b.shape(x, above ? 420 : 340, 120, 44, time, { fill: '#ffffff', stroke: hues.gray.line, size: 18, bold: true, zone });
        b.shape(x + 48, 392, 24, 24, '', { shape: 'ellipse', fill: hues[hue].line, zone });
        b.note(x, above ? 244 : 432, text, hue, { zone, w: 270, h: 130 });
      });
      const y = 652;
      const made = [['Ce qui l’a rendu possible|What made it possible', 'pink', ['Un essai manquant|A missing test', 'Une alerte peu claire|An unclear alert', '', '', '', '']], ['Ce qui a aidé|What helped', 'green', ['Un retour arrière déjà répété|A rollback we had rehearsed', '', '', '', '', '']], ['Ce qui reste flou|What is still unclear', 'yellow', ['Pourquoi l’alerte est-elle arrivée si tard ?|Why did the alert come so late?', '', '', '', '', '']]].map(([title, hue, notes], index) => b.grid(index * 624, y, 3, title, hue, notes));
      b.actions(made[0].bottom + 32, W, { hue: 'gray', example: 'Ajouter un essai de l’envoi avant chaque mise à jour|Add a submission test before every update' });
    },
  },
};
