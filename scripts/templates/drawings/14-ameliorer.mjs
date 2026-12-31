import { blank, hues, ink, strong } from '../kit.mjs';

export default {
  'boucle-amelioration': {
    name: 'Boucle d’amélioration (PDCA)|Improvement cycle (PDCA)',
    description: 'Prévoir, essayer, mesurer, décider : une petite amélioration à la fois, puis on recommence.|Plan, do, check, act: one small improvement at a time, then start again.',
    category: 'solving', also: ['project', 'services'],
    time: [30, 45], people: [2, 8],
    keywords: 'pdca roue deming amélioration continue qualité cycle kaizen essai|pdca deming wheel continuous improvement quality cycle kaizen experiment',
    draw(b) {
      const W = 1900, H = 1180;
      b.header(W, 'Boucle d’amélioration|Improvement cycle', 'Choisissez un essai qui tient en deux semaines. Un tour rapide et imparfait apprend plus qu’un grand plan.|Choose a trial that fits in two weeks. One quick, imperfect turn teaches more than a big plan.');
      const wheel = b.zone(0, 0, W, H, 'Notre tour en cours|Our current turn', 'gray', { fill: '#ffffff' });
      const on = { zone: wheel };
      const parts = [['1. Prévoir|1. Plan', 'blue', 32, 72, ['Le but : 10 minutes d’attente au lieu de 25|The aim: a 10-minute wait instead of 25', 'Notre pari : trier à l’entrée suffit|Our bet: sorting at the door is enough']], ['2. Essayer|2. Do', 'green', 1128, 72, ['Un agent trie les demandes, le matin|One person sorts requests, mornings only', 'Ce qui s’est passé autrement que prévu|What happened differently from the plan']], ['4. Décider|4. Act', 'purple', 32, 664, ['Garder, ajuster ou abandonner ?|Keep, adjust or drop?', 'Le prochain tour portera sur…|The next turn will be about…']], ['3. Mesurer|3. Check', 'orange', 1128, 664, ['Attente : 14 minutes en moyenne|Wait: 14 minutes on average', 'Ce que nous ne savions pas|What we did not know']]];
      for (const [title, hue, x, y, notes] of parts) {
        b.band(x, y, 740, 64, title, hue, { size: 28, ...on });
        [...notes, ''].forEach((text, index) => b.note(x, y + 80 + index * 134, text, hue, { zone: wheel, w: 740, h: 120 }));
      }
      const core = b.shape(830, 470, 240, 240, 'Deux semaines|Two weeks', { shape: 'ellipse', fill: ink, color: '#ffffff', size: 22, bold: true, ...on });
      const turn = (x, y, w, h, figure, hue) => b.shape(x, y, w, h, '', { shape: figure ? 'rectangle' : 'block-arrow', ...(figure && { figure }), fill: strong(hue), ...on });
      turn(800, 240, 300, 90, undefined, 'blue'); turn(1440, 562, 90, 90, 'arrow-down', 'green'); turn(800, 850, 300, 90, 'arrow-left', 'orange'); turn(370, 562, 90, 90, 'arrow-up', 'purple');
      return core;
    },
  },
  sipoc: {
    name: 'Processus en une vue (SIPOC)|Process at a glance (SIPOC)',
    description: 'Cadrer un processus avant de le détailler : qui fournit, ce qui entre, les étapes, ce qui sort et pour qui.|Frame a process before going into detail: who supplies, what goes in, the steps, what comes out and for whom.',
    category: 'solving', also: ['services', 'project'],
    time: [30, 45], people: [3, 8],
    keywords: 'sipoc fournisseurs entrées processus sorties clients cadrage lean six sigma|sipoc suppliers inputs process outputs customers scope lean six sigma',
    draw(b) {
      const W = 2000;
      b.header(W, 'Processus en une vue|Process at a glance', 'Commencez par le milieu, en cinq étapes au plus. Allez ensuite vers la droite, puis revenez à gauche.|Start in the middle, with five steps at most. Then move to the right, and come back to the left.');
      const columns = [['S', 'Fournisseurs|Suppliers', 'gray', 'Qui apporte de quoi travailler ?|Who provides what we need?', ['Le demandeur|The applicant', 'Les impôts|The tax office']], ['I', 'Entrées|Inputs', 'blue', 'De quoi avons-nous besoin ?|What do we need?', ['Un formulaire|A form', 'Un justificatif|A supporting document']], ['P', 'Processus|Process', 'purple', 'Que faisons-nous ?|What do we do?', []], ['O', 'Sorties|Outputs', 'green', 'Que produisons-nous ?|What do we produce?', ['Une décision écrite|A written decision', 'Un dossier classé|A filed record']], ['C', 'Bénéficiaires|Customers', 'orange', 'Qui en a besoin ?|Who needs it?', ['La famille|The family', 'L’école|The school']]];
      columns.forEach(([letter, title, hue, question, notes], index) => {
        const x = index * 404, w = 384;
        b.band(x, 0, w, 88, letter, hue, { size: 48 });
        const zone = b.zone(x, 100, w, 830, title, hue);
        b.text(x + 20, 160, w - 40, question, { size: 20, color: hues[hue].ink, zone });
        if (letter !== 'P') { [...notes, '', ''].forEach((text, rank) => b.note(x + 20, 224 + rank * 174, text, hue, { zone, w: w - 40, h: 160 })); return; }
        const made = ['Recevoir|Receive', 'Vérifier|Check', 'Étudier|Review', 'Décider|Decide', 'Répondre|Reply'].map((text, rank) => b.shape(x + 50, 214 + rank * 140, w - 100, 100, text, { stroke: hues.purple.line, strokeWidth: 3, size: 24, bold: true, zone }));
        made.slice(1).forEach((step, rank) => b.link(made[rank], step, { color: hues.purple.line, route: 'straight', width: 4 }));
      });
      b.table(0, 962, [500, 500, 500, 500], [56, 84], [['Cela commence quand…|It starts when…', 'Cela finit quand…|It ends when…', 'Durée aujourd’hui|Time today', 'Ce que l’on veut améliorer|What we want to improve'], ['La demande est déposée|The request is submitted', 'La réponse est reçue|The reply is received', '18 jours|18 days', 'Les allers-retours sur les pièces|Back-and-forth over documents']], { hue: 'gray', size: 20 });
    },
  },
  'chaine-de-valeur': {
    name: 'Chaîne de valeur|Value stream map',
    description: 'Mesurer, étape par étape, le temps de travail et le temps d’attente, pour voir où une demande dort.|Measure work time and waiting time, step by step, to see where a request sits idle.',
    category: 'solving', also: ['services', 'agile', 'project'],
    time: [90, 120], people: [3, 8],
    keywords: 'vsm flux de valeur gaspillage attente délai goulot lean cartographie|vsm value stream mapping waste lead time bottleneck lean flow',
    draw(b) {
      const W = 1912;
      b.header(W, 'Chaîne de valeur|Value stream map', 'Suivez une vraie demande, chronomètre en main. L’essentiel du délai se cache presque toujours entre les étapes.|Follow one real request, stopwatch in hand. Most of the delay almost always hides between the steps.');
      const flow = b.zone(0, 0, W, 660, 'Le trajet d’une demande|The journey of one request', 'blue', { fill: '#ffffff' });
      const steps = [['Recevoir|Receive', '5 min', '2 jours|2 days'], ['Vérifier|Check', '15 min', '6 jours|6 days'], ['Étudier|Review', '40 min', '4 jours|4 days'], ['Signer|Sign', '2 min', '5 jours|5 days'], ['Répondre|Reply', '10 min', '']];
      const boxes = steps.map(([text, work, wait], index) => {
        const x = 32 + index * 392;
        const box = b.band(x, 90, 240, 100, text, 'blue', { zone: flow, size: 26 });
        b.shape(x, 200, 240, 130, 'Qui ? Combien par semaine ?|Who? How many per week?', { stroke: hues.blue.note, size: 20, zone: flow });
        b.shape(x, 350, 240, 60, work, { fill: hues.green.note, color: hues.green.ink, size: 22, bold: true, zone: flow });
        if (wait) { b.shape(x + 256, 210, 120, 110, '!', { shape: 'triangle', fill: hues.yellow.note, stroke: hues.yellow.line, color: hues.yellow.ink, size: 28, bold: true, zone: flow }); b.shape(x + 246, 350, 140, 60, wait, { fill: hues.pink.note, color: hues.pink.ink, size: 20, bold: true, zone: flow }); }
        return box;
      });
      boxes.slice(1).forEach((box, index) => b.link(boxes[index], box, { color: hues.blue.line, route: 'straight', width: 5 }));
      const bars = [['Temps de travail : 1 h 12|Work time: 1 h 12 min', 'green', 420], ['Temps d’attente : 17 jours|Waiting time: 17 days', 'pink', 1418]];
      b.band(32, 450, bars[0][2], 80, bars[0][0], 'green', { zone: flow, size: 22 }); b.band(462, 450, bars[1][2], 80, bars[1][0], 'pink', { zone: flow, size: 22 });
      b.text(32, 556, W - 64, 'Sur 17 jours, on ne travaille qu’un peu plus d’une heure sur la demande. Où gagner du temps : dans les cases bleues, ou entre elles ?|Out of 17 days, the request is only worked on for a little over an hour. Where is time to be saved: inside the blue boxes, or between them?', { size: 22, zone: flow });
      const made = [['D’où viennent les attentes|Where the waiting comes from', 'pink', ['Une signature le jeudi seulement|Signatures on Thursdays only', 'Une pièce redemandée|A document asked for twice', '', '', '', '']], ['Ce que l’on peut supprimer|What we can remove', 'orange', ['Une double saisie|Entering data twice', '', '', '', '', '']], ['Le trajet que nous voulons|The journey we want', 'green', ['Signer chaque jour|Sign every day', '', '', '', '', '']]].map(([title, hue, notes], index) => b.grid(index * 660, 692, 3, title, hue, notes));
      b.actions(made[0].bottom + 32, W, { rows: 2, example: 'Refaire la mesure dans un mois|Measure again in a month' });
    },
  },
  qqoqccp: {
    name: 'Les sept questions (QQOQCCP)|Five Ws and two Hs',
    description: 'Qui, quoi, où, quand, comment, combien, pourquoi : faire le tour d’une situation sans rien oublier.|Who, what, where, when, why, how, how much: go around a situation without missing anything.',
    category: 'solving', also: ['project', 'research'],
    time: [20, 30], people: [1, 8],
    keywords: 'qui quoi où quand comment combien pourquoi analyse cadrage problème 5w2h|who what where when why how 5w2h problem framing analysis',
    draw(b) {
      const W = 1880, H = 1110;
      b.header(W, 'Les sept questions|Five Ws and two Hs', 'Répondez par des faits et des chiffres. « On ne sait pas » est une bonne réponse : elle dit quoi aller vérifier.|Answer with facts and figures. “We don’t know” is a good answer: it tells you what to go and check.');
      const board = b.zone(0, 0, W, H, 'La situation, sous tous les angles|The situation, from every angle', 'gray');
      b.shape(660, 420, 560, 300, 'Les plateaux de la cantine partent à moitié pleins à la poubelle|Cafeteria trays go into the trash half full', { shape: 'ellipse', fill: ink, color: '#ffffff', size: 24, bold: true, zone: board });
      const asks = [['Qui ?|Who?', 'blue', 32, 72, 'Les 6 à 8 ans surtout|Mostly 6- to 8-year-olds'], ['Quoi ?|What?', 'teal', 648, 72, 'Légumes et pain|Vegetables and bread'], ['Où ?|Where?', 'green', 1264, 72, 'Au premier service|At the first sitting'], ['Quand ?|When?', 'yellow', 32, 442, 'Le lundi et le vendredi|On Mondays and Fridays'], ['Combien ?|How much?', 'pink', 1264, 442, '110 g par enfant|4 oz per child'], ['Comment ?|How?', 'orange', 324, 812, 'Portion unique, vingt minutes|One portion size, twenty minutes'], ['Pourquoi ?|Why?', 'purple', 972, 812, 'On ne sait pas encore|We don’t know yet']];
      for (const [title, hue, x, y, hint] of asks) {
        b.band(x, y, 584, 56, title, hue, { zone: board });
        b.note(x, y + 68, hint, hue, { zone: board, w: 286, h: 190 }); b.note(x + 298, y + 68, '', hue, { zone: board, w: 286, h: 190 });
      }
      b.table(0, H + 32, [940, 940], [56, 80], [['Le problème, reformulé en une phrase|The problem, rewritten in one sentence', 'Ce qu’il faut aller vérifier|What we need to go and check'], ['', 'Demander aux enfants pourquoi ils laissent|Ask the children why they leave food']], { hue: 'gray', size: 20 });
    },
  },
  pareto: {
    name: 'Diagramme de Pareto|Pareto chart',
    description: 'Compter les causes d’un problème et repérer les deux ou trois qui en font l’essentiel.|Count the causes of a problem and spot the two or three that account for most of it.',
    category: 'solving', also: ['prioritizing', 'diagrams'],
    time: [30, 45], people: [1, 6],
    keywords: '80/20 vingt quatre-vingts causes fréquence graphique barres qualité|80/20 rule causes frequency bar chart quality analysis',
    draw(b) {
      const W = 1880;
      b.header(W, 'Diagramme de Pareto|Pareto chart', 'Comptez d’abord, pendant une ou deux semaines. Rangez ensuite les causes de la plus fréquente à la plus rare.|Count first, for a week or two. Then sort the causes from most to least frequent.');
      const rows = [['Pièce manquante|Missing document', 84, '42 %|42%'], ['Case oubliée|Box left blank', 58, '71 %|71%'], ['Photo floue|Blurry photo', 26, '84 %|84%'], ['Mauvais type|Wrong type', 18, '93 %|93%'], ['Non signé|Not signed', 9, '98 %|98%'], ['Autre|Other', 5, '100 %|100%']];
      b.chart(0, 0, 1120, 760, { title: 'Dossiers renvoyés, par cause|Returned files, by cause', series: 'Dossiers|Files', rows: rows.map(([label, value]) => [label, value]) });
      const side = 1152;
      b.table(side, 0, [380, 160, 188], [60, ...Array(8).fill(87.5)], [['Cause|Cause', 'Nombre|Count', 'Cumul|Running %'], ...rows.map(([label, value, total]) => [label, String(value), total]), ['Total|Total', '200', ''], ['', '', '']], { hue: 'gray', size: 20, center: [1, 2], firstBold: true, fills: { '1:0': hues.orange.note, '1:1': hues.orange.note, '1:2': hues.orange.note, '2:0': hues.orange.note, '2:1': hues.orange.note, '2:2': hues.orange.note } });
      b.box(0, 792, W, 84, 'Deux causes sur six expliquent 71 % des renvois : c’est là qu’il faut agir d’abord.|Two causes out of six explain 71% of returns: that is where to act first.', 'orange', { size: 26, bold: true });
      const made = ['Pièce manquante : que faire ?|Missing document: what to do?', 'Case oubliée : que faire ?|Box left blank: what to do?'].map((title, index) => { const zone = b.zone(index * 948, 908, 932, 252, title, ['blue', 'teal'][index]); b.notes(zone, index * 948 + 24, 980, [['Une liste en tête du formulaire|A checklist at the top of the form', 'Signaler les cases vides|Highlight empty boxes'][index], '', '', ''], ['blue', 'teal'][index], 4, 228); return zone; });
      return made;
    },
  },
  'champ-de-forces': {
    name: 'Champ de forces|Force field analysis',
    description: 'Voir ce qui pousse un changement et ce qui le freine, puis choisir sur quoi agir.|See what drives a change and what holds it back, then choose where to act.',
    category: 'solving', also: ['strategy', 'project', 'teams'],
    time: [30, 45], people: [3, 10],
    keywords: 'lewin conduite du changement freins moteurs résistances leviers|lewin change management driving restraining forces resistance levers',
    draw(b) {
      const W = 1900;
      b.header(W, 'Champ de forces|Force field analysis', 'Donnez à chaque force un poids de 1 à 5. Alléger un frein marche souvent mieux qu’ajouter un moteur.|Give each force a weight from 1 to 5. Easing a brake often works better than adding a driver.');
      b.shape(790, 0, 320, 868, 'Le changement : passer aux dossiers sans papier|The change: going paperless', { fill: ink, color: '#ffffff', size: 28, bold: true });
      const forces = [['green', 0, 'Ce qui pousse|What drives it', ['Moins de place prise|Less storage space', 'Travail à distance possible|Remote work possible', 'Une demande des usagers|Users are asking for it', '', '']], ['pink', 1140, 'Ce qui freine|What holds it back', ['La peur de perdre un dossier|Fear of losing a file', 'Des écrans trop petits|Screens that are too small', 'Un logiciel mal connu|Unfamiliar software', '', '']]];
      const weights = [['4', '3', '5', '', ''], ['5', '2', '3', '', '']];
      forces.forEach(([hue, x, title, notes], side) => {
        b.band(x, 0, 760, 64, title, hue, { size: 26 });
        notes.forEach((text, index) => {
          const y = 84 + index * 160;
          const circle = side ? x + 648 : x, note = side ? x + 128 : x + 128;
          b.shape(circle, y + 16, 112, 112, weights[side][index], { shape: 'ellipse', fill: hues[hue].zone, stroke: strong(hue), strokeWidth: 3, color: hues[hue].ink, size: 32, bold: true });
          b.note(note, y, text, hue, { w: 504, h: 144 });
          b.shape(side ? x : x + 648, y + 34, 112, 76, '', { shape: side ? 'rectangle' : 'block-arrow', ...(side && { figure: 'arrow-left' }), fill: strong(hue) });
        });
      });
      b.table(0, 900, [950, 950], [56, 76, 76], [['Le frein que nous allégeons d’abord, et comment|The brake we ease first, and how', 'Le moteur que nous renforçons, et comment|The driver we strengthen, and how'], ['Montrer la copie de sauvegarde à toute l’équipe|Show the whole team how the backup works', ''], ['', '']], { hue: 'gray', size: 20 });
    },
  },
};
