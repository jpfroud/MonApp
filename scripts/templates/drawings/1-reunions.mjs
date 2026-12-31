import { hues, ink } from '../kit.mjs';

const who = ['Qui', 'Who'];
const when = ['Pour quand', 'By when'];
const blank = (rows, columns) => Array.from({ length: rows }, () => Array(columns).fill(''));

export default {
  'ordre-du-jour': {
    name: ['Ordre du jour et compte rendu', 'Agenda and minutes'],
    description: ['Préparer la réunion, puis noter au même endroit les décisions et les suites à donner.', 'Prepare the meeting, then record decisions and next steps in the same place.'],
    category: 'meetings', also: ['project'],
    time: 60, people: [3, 12],
    keywords: ['réunion comité point séance relevé de décisions actions notes', 'meeting committee notes decisions action items'],
    draw(b) {
      const W = 1964;
      b.header(W, ['Ordre du jour et compte rendu', 'Agenda and minutes'], ['Envoyez la partie gauche avant la réunion. Remplissez la partie droite ensemble, avant de se quitter.', 'Share the left side before the meeting. Fill in the right side together before everyone leaves.']);
      const about = b.zone(0, 0, 900, 324, ['Avant la réunion', 'Before the meeting'], 'blue');
      b.note(32, 84, ['Le but : à la fin, nous aurons…', 'The goal: by the end, we will have…'], 'blue', { zone: about, w: 404, h: 208 });
      [[['Date et lieu', 'Date and place'], ['Jour, heure, salle ou lien', 'Day, time, room or link']], [['Participants', 'Attendees'], ['Qui décide, qui contribue', 'Who decides, who contributes']], [['À lire avant', 'Read beforehand'], ['Documents utiles', 'Useful documents']]]
        .forEach(([label, hint], index) => {
          b.text(468, 80 + index * 74, 400, label, { size: 20, bold: true, color: hues.blue.ink, zone: about });
          b.text(468, 108 + index * 74, 400, hint, { size: 20, zone: about });
        });
      b.text(0, 364, 900, ['Ordre du jour', 'Agenda'], { size: 28, bold: true });
      b.table(0, 416, [70, 430, 200, 200], [52, ...Array(6).fill(76)], [['', ['Sujet', 'Topic'], who, ['Durée', 'Time']],
        ['1', ['Accueil et but de la réunion', 'Welcome and goal of the meeting'], '', '5 min'], ['2', ['Un sujet, formulé comme une question', 'A topic, worded as a question'], '', '20 min'], ['3', '', '', ''], ['4', '', '', ''], ['5', '', '', ''],
        ['6', ['Relire les décisions et les suites', 'Review decisions and next steps'], '', '10 min']], { hue: 'blue', center: [0, 3] });
      const decided = b.grid(940, 0, 4, ['Ce que nous avons décidé', 'What we decided'], 'green', [['Une décision par post-it', 'One decision per note'], '', '', '']);
      const parked = b.grid(1756, 0, 1, ['Plus tard', 'Later'], 'yellow', [['À traiter une autre fois', 'For another time']]);
      const top = Math.max(decided.bottom, parked.bottom) + 40;
      b.text(940, top, 1024, ['Les suites à donner', 'Next steps'], { size: 28, bold: true });
      b.table(940, top + 52, [584, 220, 220], [52, ...Array(6).fill(76)], [[['Action, avec un verbe', 'Action, starting with a verb'], who, when], [['Envoyer le compte rendu', 'Send the minutes'], '', ''], ...blank(5, 3)], { hue: 'green' });
    },
  },
  'point-quotidien': {
    name: ['Point quotidien', 'Daily check-in'],
    description: ['Quinze minutes debout : où en est chacun, ce qui vient et ce qui bloque.', 'Fifteen minutes standing up: where everyone is, what comes next, and what is in the way.'],
    category: 'meetings', also: ['agile'],
    time: 15, people: [3, 10],
    keywords: ['réunion quotidienne mêlée daily stand-up debout matin équipe', 'daily stand-up scrum morning team meeting'],
    draw(b) {
      b.header(1720, ['Point quotidien', 'Daily check-in'], ['Chacun parle deux minutes. Ce qui demande plus de temps va à droite et se traite après, à quelques-uns.', 'Two minutes each. Anything that needs longer goes on the right and is handled afterwards by those concerned.']);
      b.table(0, 0, [220, 353, 353, 354], [60, ...Array(6).fill(110)], [[who, ['Fait depuis hier', 'Done since yesterday'], ['Prévu aujourd’hui', 'Planned today'], ['Ce qui bloque', 'What is in the way']],
        [['Prénom', 'First name'], ['Ce qui est terminé, pas ce qui est commencé', 'What is finished, not what was started'], ['Une ou deux choses, pas dix', 'One or two things, not ten'], ['De qui ou de quoi j’ai besoin', 'Who or what I need']], ...blank(5, 4)], { hue: 'teal', size: 20, firstBold: true });
      const later = b.grid(1320, 0, 2, ['À voir après le point', 'To discuss after'], 'orange', [['Un sujet et les personnes utiles', 'A topic and the people needed'], '', '', '', '', '']);
      b.text(1320, later.bottom + 16, 400, ['Relisez cette liste avant de partir.', 'Read this list again before you leave.'], { size: 18 });
    },
  },
  'brise-glace': {
    name: ['Brise-glace : météo et questions', 'Icebreaker: weather and questions'],
    description: ['Dix minutes pour commencer un atelier : la météo de chacun, puis une question au choix.', 'Ten minutes to open a workshop: how everyone feels today, then a question of their choice.'],
    category: 'connecting', also: ['meetings'],
    time: 10, people: [4, 16],
    keywords: ['icebreaker energizer tour de table humeur météo présentation connaissance équipe', 'check-in energizer warm-up mood weather introductions team building'],
    draw(b) {
      const W = 1864;
      b.header(W, ['Quel temps fait-il chez vous ?', 'What’s your weather today?'], ['Écrivez votre prénom sur un post-it et posez-le sous votre météo du jour. Puis choisissez une question et répondez à voix haute.', 'Write your first name on a note and place it under today’s weather. Then pick a question and answer out loud.']);
      const skies = [[['Grand soleil', 'Sunny'], 'yellow'], [['Éclaircies', 'Bright spells'], 'blue'], [['Nuages', 'Cloudy'], 'gray'], [['Orage', 'Stormy'], 'purple']];
      const w = (W - 3 * 32) / 4;
      skies.forEach(([title, hue], index) => {
        const x = index * (w + 32);
        const sky = b.zone(x, 0, w, 644, title, hue);
        const middle = x + w / 2;
        if (index < 2) b.shape(middle - (index ? 90 : 60), 84, 120, 120, '', { shape: 'ellipse', fill: '#ffd23f', stroke: '#e8a400', zone: sky });
        if (index) b.shape(middle - 70, index === 1 ? 118 : 88, 170, 104, '', { shape: 'ellipse', figure: 'cloud', fill: ['', '#ffffff', '#cfd8df', '#a99bc9'][index], stroke: ['', '#8fb4d9', '#8b9aa6', '#6f45c9'][index], zone: sky });
        if (index === 3) for (const dx of [-30, 20, 70]) b.line(middle + dx, 200, middle + dx - 16, 232, { color: '#6f45c9', width: 5, zone: sky, layer: 1 });
        b.note(x + 40, 256, index ? '' : ['Votre prénom', 'Your first name'], hue, { zone: sky });
        for (const [column, row] of [[1, 0], [0, 1], [1, 1]]) b.note(x + 40 + column * 192, 256 + row * 192, '', hue, { zone: sky });
      });
      b.text(0, 684, W, ['Une question à choisir', 'Pick a question'], { size: 32, bold: true });
      const questions = [[['Quel petit geste rend une journée de travail meilleure ?', 'What small gesture makes a working day better?'], 'pink'], [['Quel lieu conseilleriez-vous à un ami ?', 'What place would you recommend to a friend?'], 'orange'], [['Qu’avez-vous appris récemment, même d’inutile ?', 'What have you learned lately, however useless?'], 'teal'],
        [['Quel métier vouliez-vous faire enfant ?', 'What job did you want as a child?'], 'blue'], [['Quel objet sur votre bureau raconte une histoire ?', 'Which object on your desk has a story?'], 'green'], [['Quel talent peu de collègues vous connaissent ?', 'What talent do few colleagues know you have?'], 'purple']];
      const card = (W - 2 * 32) / 3;
      questions.forEach(([text, hue], index) => {
        const x = index % 3 * (card + 32), y = 748 + Math.floor(index / 3) * 172;
        b.shape(x, y, card, 140, text, { fill: hues[hue].note, stroke: hues[hue].line, color: hues[hue].ink, size: 24, bold: true });
      });
    },
  },
};
