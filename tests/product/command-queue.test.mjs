import assert from 'node:assert/strict';
import { afterEach, beforeEach, mock, test } from 'node:test';
import { CommandQueue, commandPatience } from '../../src/command-queue.ts';
import { ForeignChanges } from '../../src/foreign-changes.ts';

/** Délai d’affichage simulé : une écriture n’est à l’écran qu’à l’image suivante. */
const frame = 10;

/** Avancer par petits pas : un minuteur créé pendant une avance d’un seul coup partirait de l’heure d’arrivée. */
function pass(time) {
  for (let step = 0; step < time; step += frame) mock.timers.tick(frame);
}

/**
 * Tableau réduit, dont l’historique est tenu comme dans l’application : une étape n’est inscrite qu’à la confirmation, sauf une création ;
 * rétablir lui donne un numéro neuf ; une action commencée pendant une annulation empêche de la rétablir.
 */
function board(latency = () => 250) {
  const state = { places: { a: 0, b: 0, c: 0 }, undo: [], redo: [], order: 0, flights: new Set(), selection: 'a', context: 'édition',
    online: true, fresh: true, hidden: false, reports: [], log: [], held: 0, selecting: 0 };
  let drawing;
  const drawn = () => {
    state.fresh = false;
    clearTimeout(drawing);
    drawing = setTimeout(() => { state.fresh = true; queue.look(true); queue.advance(); }, frame);
  };
  const queue = new CommandQueue({
    fresh: () => state.fresh, online: () => state.online, selection: () => state.selection, tool: () => 'select', context: () => state.context,
    calm: () => !state.flights.size, lastOrder: () => state.order,
    steps: () => state.undo.map(({ order }) => order), undone: () => state.redo.at(-1), hidden: () => state.hidden,
    report: reason => state.reports.push(reason),
  });
  const send = (id, refused, accept, reject) => {
    const flight = { id };
    state.flights.add(flight);
    drawn();
    setTimeout(() => {
      state.flights.delete(flight);
      if (refused) reject?.(); else accept();
      drawn();
    }, latency());
  };
  const free = id => !queue.open && ![...state.flights].some(flight => flight.id === id || flight.id === '*');
  const calm = () => !queue.open && !state.flights.size;
  const record = entry => {
    state.undo = [...state.undo, entry].sort((left, right) => left.order - right.order);
    state.redo = [];
  };
  /** Déplacer : une étape par objet, comme un groupe d’objets libres. */
  const move = (id, step, { refused, again, known, done, reads, pieces = 1, ...more } = {}) => {
    state.held++;
    queue.request({ target: state.selection, ready: () => free(id), ...more, run() {
      state.held--;
      state.log.push([id, step]);
      const attempt = again => {
        const order = ++state.order;
        send(id, refused || again, () => {
          state.places[id] += step;
          record({ order, id, step, action: step });
          done?.();
        }, () => {
          queue.refuse(order);
          if (again) queue.retry(order, () => attempt(false));
          known?.();
        });
      };
      for (let piece = 0; piece < pieces; piece++) attempt(again);
      // Un rendu forcé pendant le départ relit la file, pour montrer ou non « Annuler ».
      if (reads) void queue.acting;
    } });
  };
  /** Changer un niveau de verrou : une lecture puis plusieurs écritures, une seule étape numérotée à la fin. */
  const level = (id, step, { refused, known, done } = {}) => {
    state.held++;
    queue.request({ target: state.selection, ready: calm, run() {
      state.held--;
      const action = queue.begin();
      setTimeout(() => {
        // Une première écriture prend un numéro, que l’étape finale remplace.
        if (!refused) action.write(() => state.order++);
        send('*', refused, () => {
          state.places[id] += step;
          action.write(() => record({ order: ++state.order, id, step, action: step }));
          action.done();
          done?.();
        }, () => { action.done(); known?.(); });
      }, 5 * frame);
    } });
  };
  /** Créer n’attend pas la file, et s’inscrit aussitôt. */
  const create = (id, step) => {
    state.places[id] = step;
    record({ order: ++state.order, id, step, created: true, action: step });
    drawn();
  };
  const undo = ({ done } = {}) => queue.request({ kind: 'undo', ready: calm, run(step) {
    const entry = state.undo.find(({ order }) => order === step);
    if (!entry) return;
    // Défaire un verrou prend un numéro, sans être une action à annuler.
    if (entry.step % 3 === 0) state.order++;
    const { order } = state;
    send(entry.id, false, () => {
      if (entry.created) delete state.places[entry.id];
      else state.places[entry.id] -= entry.step;
      state.undo = state.undo.filter(item => item !== entry);
      if (state.order === order) state.redo = [...state.redo, { ...entry }];
      done?.(entry.action);
    });
  } });
  const redo = ({ done } = {}) => queue.request({ kind: 'redo', ready: calm, run() {
    const entry = state.redo.at(-1);
    if (!entry) return;
    const order = ++state.order;
    send(entry.id, false, () => {
      state.places[entry.id] = (state.places[entry.id] ?? 0) + entry.step;
      state.redo = state.redo.filter(item => item !== entry);
      state.undo = [...state.undo, { ...entry, order }].sort((left, right) => left.order - right.order);
      done?.(entry.action);
    });
  } });
  /** La personne choisit un autre objet. */
  const choose = id => { state.selection = id; drawn(); };
  /** Une création choisit son résultat, sauf si la personne a choisi autre chose depuis `origin`. */
  const select = (id, origin) => {
    if (!queue.still(origin)) return;
    queue.follow(id, origin);
    state.selection = id;
    drawn();
  };
  /** Copie d’un objet déplacé : elle n’a pas de cible, et ne se choisit qu’à la confirmation du serveur. */
  const copy = (id, name) => queue.request({ ready: () => free(id), run() {
    const { origin } = queue;
    const order = ++state.order;
    state.selecting++;
    send(name, false, () => { state.selecting--; record({ order, id: name, step: 0, created: true, action: name }); select(name, origin); });
  } });
  const remove = () => queue.request({ target: state.selection, ready: () => !state.selecting && free(state.selection),
    run: () => { state.log.push(['supprimé', state.selection]); } });
  return { state, queue, move, level, create, undo, redo, choose, select, copy, remove };
}

beforeEach(() => mock.timers.enable({ apis: ['setTimeout', 'setInterval'] }));
afterEach(() => mock.timers.reset());

test('sans attente, une commande agit aussitôt', () => {
  const { move, queue, state } = board();
  move('a', 1);
  assert.deepEqual(state.log, [['a', 1]]);
  assert.equal(queue.size, 0);
  pass(frame);
  move('b', 1);
  assert.equal(state.log.length, 2, 'un objet libre n’attend pas l’enregistrement d’un autre');
});

test('trois annulations rapides défont trois étapes, celle en vol comprise', () => {
  const { move, queue, state, undo } = board();
  for (const step of [1, 10, 100]) { move('a', step); pass(300); }
  move('a', 1000);
  undo(); undo(); undo();
  assert.equal(queue.size, 3);
  pass(1500);
  assert.equal(state.places.a, 1);
  assert.deepEqual(state.reports, []);
});

test('une action faite après une annulation retenue garde sa place, et l’annulation suivante la vise', () => {
  const { move, state, undo } = board();
  move('a', 1);
  pass(300);
  move('a', 10);
  undo();
  move('a', 100);
  undo();
  undo();
  pass(2000);
  assert.equal(state.places.a, 0);
  assert.deepEqual(state.log.map(([, step]) => step), [1, 10, 100]);
});

test('rétablir après une annulation retenue reprend la bonne étape, et l’annulation suivante la défait', () => {
  const { move, redo, state, undo } = board();
  move('a', 1);
  pass(300);
  move('a', 10);
  undo(); undo(); redo(); redo();
  pass(2000);
  assert.equal(state.places.a, 11);
  undo(); redo(); undo();
  pass(1500);
  assert.equal(state.places.a, 1);
  assert.deepEqual(state.reports, []);
});

test('l’action refusée par le serveur n’en fait annuler aucune autre', () => {
  const { move, redo, state, undo } = board();
  move('a', 1);
  pass(300);
  move('a', 10, { refused: true });
  undo(); redo();
  pass(1000);
  assert.equal(state.places.a, 1);
  assert.deepEqual(state.reports, ['refused', 'unrestored'], 'le rétablissement comptait sur cette annulation');
  // Le refus est connu : l’annulation suivante vise l’étape précédente.
  undo();
  pass(300);
  assert.equal(state.places.a, 0);
});

test('un envoi refusé qui recommence reste la même action, pour une annulation demandée avant ou après le refus', () => {
  const both = board();
  both.move('a', 1);
  pass(300);
  both.move('a', 10, { again: true });
  both.undo();
  pass(260);
  assert.equal(both.state.places.a, 1, 'le second envoi est en route');
  both.undo();
  pass(2000);
  assert.equal(both.state.places.a, 0, 'chacune défait une étape');
  assert.deepEqual(both.state.reports, []);

  const after = board();
  after.move('a', 1);
  pass(300);
  after.move('a', 10, { again: true });
  pass(260);
  after.undo();
  pass(2000);
  assert.equal(after.state.places.a, 1, 'l’action recommencée est défaite, pas la précédente');
  assert.deepEqual(after.state.reports, []);
});

test('un nouvel essai qui commence par une lecture reste la même action ; sans nouvel envoi, rien d’autre n’est annulé', () => {
  for (const [written, left, reports] of [[true, 1, []], [false, 1, ['refused']]]) {
    const { move, queue, state, undo } = board();
    move('a', 1);
    pass(300);
    move('a', 10, { refused: true, known() {
      const action = queue.again(state.order);
      setTimeout(() => {
        if (written) action.write(() => move('a', 10));
        action.done();
      }, 100);
    } });
    undo();
    pass(300);
    assert.deepEqual([state.places.a, state.reports], [1, []], 'l’annulation attend le nouvel essai');
    pass(2000);
    assert.deepEqual([state.places.a, state.reports], [left, reports]);
  }
});

test('la seconde annulation vise l’étape précédente même si la première visait une action refusée', () => {
  const { move, state, undo } = board();
  for (const step of [1, 10]) { move('a', step); pass(300); }
  move('a', 100, { refused: true });
  undo(); undo();
  pass(1000);
  assert.equal(state.places.a, 1);
  assert.deepEqual(state.reports, ['refused']);
});

test('deux actions en vol, la seconde refusée : la première reste', () => {
  const { move, state, undo } = board();
  move('a', 1);
  pass(frame);
  move('b', 1, { refused: true });
  undo();
  pass(1000);
  assert.deepEqual(state.places, { a: 1, b: 0, c: 0 });
  assert.deepEqual(state.reports, ['refused']);
});

test('ce qui naît après une annulation retenue n’est pas annulé par elle, et l’annulation suivante le vise', () => {
  const { create, move, state, undo } = board();
  move('a', 1);
  undo();
  create('note', 2);
  create('autre', 4);
  undo();
  pass(1500);
  assert.deepEqual(state.places, { a: 0, b: 0, c: 0, note: 2 });
});

test('une création passée devant un geste retenu est bien celle que vise l’annulation suivante', () => {
  const { create, move, state, undo } = board();
  move('a', 1);
  move('a', 10);
  create('note', 2);
  undo();
  pass(1500);
  assert.deepEqual(state.places, { a: 11, b: 0, c: 0 });
});

test('un geste sur plusieurs objets libres se défait objet par objet, comme sans attente', () => {
  const { move, state, undo } = board();
  move('a', 1);
  move('a', 10, { pieces: 3 });
  undo(); undo();
  pass(2000);
  assert.equal(state.places.a, 11);
  assert.deepEqual(state.reports, []);
});

test('un changement en plusieurs écritures ne compte que pour une étape', () => {
  const { level, move, state, undo } = board();
  move('a', 1);
  pass(300);
  level('b', 5);
  undo(); undo();
  pass(1500);
  assert.deepEqual(state.places, { a: 0, b: 0, c: 0 });
  assert.deepEqual(state.reports, []);
});

test('ce qui naît pendant un changement en plusieurs écritures garde sa place, même si le changement échoue', () => {
  for (const refused of [false, true]) {
    const { create, level, state, undo } = board();
    create('avant', 1);
    pass(frame);
    level('b', 5, { refused });
    undo();
    create('note', 2);
    undo();
    pass(1500);
    assert.deepEqual(state.places, { a: 0, b: 0, c: 0, avant: 1 });
    assert.deepEqual(state.reports, refused ? ['refused'] : []);
  }
});

test('une action suivie qui en lance une autre, suivie aussi, ne compte que pour une', () => {
  const { queue, state, move, undo } = board();
  move('a', 1);
  pass(300);
  // Un réglage de texte attend, puis passe par l’écriture commune du texte, qui attend encore.
  const outer = queue.begin();
  undo();
  undo();
  let inner;
  setTimeout(() => {
    outer.write(() => { inner = queue.begin(); });
    outer.done();
    setTimeout(() => {
      inner.write(() => { state.places.b += 7; state.undo = [...state.undo, { order: ++state.order, id: 'b', step: 7, action: 7 }]; });
      inner.done();
      inner.done();
    }, 100);
  }, 100);
  pass(150);
  assert.equal(queue.open, true);
  assert.equal(queue.size, 2);
  pass(1000);
  assert.deepEqual(state.places, { a: 0, b: 0, c: 0 });
  assert.deepEqual(state.reports, []);
});

test('une action suivie qui n’avait rien à changer ne prend pas la place de la précédente', async () => {
  const { queue, state, move, undo } = board();
  move('a', 1);
  pass(300);
  let finish;
  const validate = queue.track(async action => { await new Promise(resolve => { finish = resolve; }); action.done(true); });
  const validated = validate();
  undo();
  assert.equal(queue.size, 1);
  finish();
  await validated;
  pass(1000);
  assert.equal(state.places.a, 0);
  assert.deepEqual(state.reports, []);
});

test('une commande de la barre qui en lance une autre attend aux conditions de celle-ci, à sa place', () => {
  const { queue, state, move, undo } = board();
  let inner = false;
  const ran = [];
  queue.request({ ready: () => true, run: () => queue.request({ ready: () => inner, run: () => ran.push('intérieure') }) });
  assert.equal(queue.size, 1);
  queue.request({ ready: () => true, run: () => ran.push('suivante') });
  pass(400);
  assert.deepEqual(ran, []);
  inner = true;
  pass(400);
  assert.deepEqual(ran, ['intérieure', 'suivante']);
  // Elle ne compte que pour une action.
  move('a', 1);
  pass(300);
  undo();
  pass(600);
  assert.equal(state.places.a, 0);
});

test('une commande sans effet la seconde fois n’attend qu’une fois sur la même cible', () => {
  const { queue } = board();
  let ready = false;
  const ran = [];
  const remove = target => queue.request({ once: 'supprimer', target, ready: () => ready, run: () => ran.push(target) });
  remove('a');
  remove('a');
  assert.equal(queue.size, 1);
  ready = true;
  pass(400);
  assert.deepEqual(ran, ['a']);
});

test('un rétablissement privé de sa pile par une création ne touche à rien, et le dit avec ses mots', () => {
  const { create, move, redo, state, undo } = board();
  move('a', 1);
  pass(300);
  undo();
  redo();
  create('note', 2);
  pass(1000);
  assert.deepEqual(state.places, { a: 0, b: 0, c: 0, note: 2 });
  assert.deepEqual(state.reports, ['unrestored']);
  // Demandé après la création, il n’a rien à rétablir : comme sans attente, il se tait.
  undo();
  create('autre', 4);
  redo();
  pass(1000);
  assert.deepEqual(state.places, { a: 0, b: 0, c: 0, autre: 4 });
  assert.deepEqual(state.reports, ['unrestored']);
});

test('choisir un autre objet, changer d’accès ou perdre sa cible abandonne la commande, et la suite continue', () => {
  const { move, queue, state } = board();
  move('a', 1);
  move('a', 10);
  move('b', 1, { target: 'b' });
  state.selection = 'b';
  pass(frame);
  assert.deepEqual(state.reports, ['selection']);
  assert.deepEqual(state.log, [['a', 1], ['b', 1]]);
  move('b', 10);
  state.context = 'lecture';
  pass(2 * frame);
  move('b', 100, { lost: () => 'object' });
  pass(50);
  assert.deepEqual(state.reports, ['selection', 'context', 'object']);
  assert.equal(queue.size, 0);
});

test('la sélection posée par la commande précédente est suivie, une fois affichée', () => {
  const { move, queue, state } = board();
  move('a', 1);
  const { origin } = queue;
  move('a', 10);
  queue.follow('copie', origin);
  pass(300);
  assert.equal(state.log.length, 1, 'l’ancienne sélection est encore à l’écran');
  assert.deepEqual(state.reports, []);
  state.selection = 'copie';
  pass(50);
  assert.equal(state.log.length, 2);
});

test('rien ne part hors ligne ni d’un écran en retard ; après huit secondes sans progrès, tout est abandonné et annoncé une fois', () => {
  const { move, queue, state, undo } = board();
  move('a', 1);
  move('a', 10);
  undo();
  state.online = false;
  pass(commandPatience - 100);
  assert.equal(state.log.length, 1);
  assert.equal(queue.size, 2);
  pass(200);
  assert.deepEqual(state.reports, ['late']);
  assert.equal(queue.size, 0);
  state.online = true;
  state.fresh = false;
  move('a', 100);
  assert.equal(queue.size, 1);
  state.fresh = true;
  pass(50);
  assert.deepEqual(state.log.map(([, step]) => step), [1, 100]);
});

test('chaque départ relance le délai, et un onglet masqué le suspend', () => {
  const { move, queue, state } = board(() => 3000);
  for (let step = 1; step <= 5; step++) move('a', step);
  pass(16_000);
  assert.equal(state.places.a, 15);
  state.flights.add({ id: 'a' });
  move('a', 1);
  state.hidden = true;
  pass(3 * commandPatience);
  assert.equal(queue.size, 1);
  state.hidden = false;
  pass(commandPatience);
  assert.deepEqual(state.reports, ['late']);
});

test('une touche tenue s’ajoute à la commande retenue, des appuis distincts restent des étapes', () => {
  const { move, queue, state } = board();
  move('a', 1);
  const steps = [];
  const press = repeat => {
    const command = { target: 'a', by: 1, ready: () => !state.flights.size, run() { steps.push(this.by); },
      joins(held) { if (!repeat || !held.by) return false; held.by += command.by; return true; } };
    queue.request(command);
  };
  press(false); press(true); press(true); press(false);
  assert.equal(queue.size, 2);
  pass(400);
  assert.deepEqual(steps, [3, 1]);
});

test('un geste abandonné rend la main au canevas une seule fois ; parti, il ne l’a jamais rendue', () => {
  const { move, queue, state } = board();
  const released = [];
  let touched = false;
  const gesture = (name, more) => ({ target: undefined, dropped: () => released.push(name), ...more });
  move('a', 1);
  move('a', 10, gesture('parti'));
  move('b', 100, gesture('touché', { ready: () => true, lost: () => touched ? 'object' : undefined }));
  move('c', 1000, gesture('trop tard', { ready: () => false }));
  touched = true;
  pass(400);
  assert.deepEqual(released, ['touché']);
  assert.deepEqual(state.log.map(([id]) => id), ['a', 'a'], 'le geste abandonné ne retient pas les suivants, et ne part pas');
  pass(commandPatience + 300);
  assert.deepEqual(released, ['touché', 'trop tard']);
  assert.deepEqual(state.reports, ['object', 'late']);
  assert.equal(queue.size, 0);
});

test('une répétition ne rejoint que le dernier rang : une autre commande demandée entre les deux garde sa place', () => {
  const { move, queue, state } = board();
  move('a', 1);
  const steps = [];
  const press = () => queue.request({ target: 'a', by: 1, ready: () => !state.flights.size, run() { steps.push(this.by); },
    joins(held) { if (!held.by) return false; held.by += 1; return true; } });
  press(); press();
  move('a', 10, { ready: () => !state.flights.size });
  press(); press(); press();
  assert.equal(queue.size, 3);
  pass(800);
  assert.deepEqual(steps, [2, 3]);
  assert.equal(state.places.a, 11);
});

test('renoncer à une commande qui attend la retire sans rien annoncer ; déjà partie, elle le fait savoir', () => {
  const { move, queue, state, undo } = board();
  move('a', 1);
  pass(300);
  move('a', 10);
  const calls = [];
  const ask = () => queue.request({ target: 'a', ready: () => !state.flights.size, run: () => calls.push('partie'), dropped: () => calls.push('abandonnée') });
  const withdraw = ask();
  assert.equal(withdraw(), true);
  assert.equal(withdraw(), false, 'une seule fois');
  // L’annulation demandée ensuite vise le déplacement, pas la commande retirée.
  undo();
  pass(1000);
  assert.deepEqual([calls, state.places.a, state.reports], [[], 1, []]);
  assert.equal(ask()(), false, 'partie aussitôt');
  move('a', 100);
  const late = ask();
  pass(400);
  assert.equal(late(), false, 'partie à son tour');
  assert.deepEqual([calls, queue.size], [['partie', 'partie'], 0]);
});

test('un panneau s’ouvre quand il est prêt, sans retenir les commandes', () => {
  const { move, queue, state } = board();
  let editing = true;
  let opened = 0;
  move('a', 1);
  pass(frame);
  queue.request({ kind: 'view', ready: () => !editing, run: () => opened++ });
  move('b', 1);
  assert.equal(state.log.length, 2);
  assert.equal(queue.size, 0);
  assert.equal(queue.waiting, true);
  pass(commandPatience + 100);
  assert.deepEqual(state.reports, ['late'], 'l’abandon se dit, même si rien n’est perdu');
  queue.request({ kind: 'view', ready: () => !editing, run: () => opened++ });
  editing = false;
  pass(50);
  assert.equal(opened, 1);
  assert.equal(queue.waiting, false);
});

test('un panneau retenu ne s’ouvre pas sur une autre sélection', () => {
  const { move, queue, state } = board();
  let opened = 0;
  let ready = false;
  const open = () => queue.request({ kind: 'view', target: state.selection, ready: () => ready, run: () => opened++ });
  move('a', 1);
  pass(frame);
  open();
  state.selection = 'b';
  ready = true;
  pass(50);
  assert.deepEqual([opened, state.reports, queue.waiting], [0, ['selection'], false]);
  // Il suit en revanche la sélection posée par une commande demandée avant lui.
  ready = false;
  const { origin } = queue;
  open();
  queue.follow('c', origin);
  state.selection = 'c';
  ready = true;
  pass(50);
  assert.deepEqual([opened, state.reports], [1, ['selection']]);
});

test('couper puis coller : la coupe retenue garde sa cible, le collage passe après elle', () => {
  const { move, queue, state } = board();
  move('a', 1);
  // La coupe attend la fin de l’enregistrement ; elle vise l’original.
  const removed = [];
  queue.request({ target: state.selection, ready: () => !state.flights.size, run: () => { state.order++; removed.push(state.selection); } });
  // Une création immédiate change la sélection : la coupe, demandée avant elle, ne vise pas la copie.
  const paste = id => { const { origin } = queue; state.order++; queue.follow(id, origin); state.selection = id; };
  paste('copie');
  pass(600);
  assert.deepEqual([removed, state.reports], [[], ['selection']]);
  // Rangé derrière elle, le collage n’arrive qu’ensuite, et la commande demandée après lui vise son résultat.
  state.selection = 'a';
  move('a', 1);
  queue.request({ target: state.selection, ready: () => !state.flights.size, run: () => { state.order++; removed.push(state.selection); } });
  queue.request({ ready: () => true, run: () => paste('copie') });
  queue.request({ target: 'a', ready: () => true, run: () => { state.order++; removed.push(`${state.selection}, dupliquée`); } });
  pass(900);
  assert.deepEqual([removed, state.reports], [['a', 'copie, dupliquée'], ['selection']]);
});

test('une copie retenue ne détourne pas une commande demandée ensuite sur un autre objet', () => {
  const { choose, copy, move, remove, state } = board();
  move('a', 1);
  copy('a', 'copie');
  choose('b');
  remove();
  pass(900);
  assert.deepEqual(state.log, [['a', 1], ['supprimé', 'b']]);
  assert.deepEqual([state.selection, state.reports], ['b', []]);
});

test('sans autre choix entre-temps, la commande suivante vise la copie', () => {
  const { copy, move, remove, state } = board();
  move('a', 1);
  copy('a', 'copie');
  remove();
  pass(900);
  assert.deepEqual(state.log, [['a', 1], ['supprimé', 'copie']]);
  assert.deepEqual(state.reports, []);
});

test('revenir à l’objet de départ est aussi un choix : la commande reste sur lui', () => {
  const { choose, copy, move, remove, state } = board();
  move('a', 1);
  copy('a', 'copie');
  choose('b');
  pass(2 * frame);
  choose('a');
  remove();
  pass(900);
  assert.deepEqual([state.log.at(-1), state.selection, state.reports], [['supprimé', 'a'], 'a', []]);
});

test('ne rien choisir, alors que rien ne l’est, reste un choix : la copie en route ne se sélectionne pas', () => {
  const { choose, copy, queue, state } = board();
  choose('');
  pass(frame);
  copy('a', 'copie');
  queue.chooseNothing();
  pass(1000);
  assert.equal(state.selection, '');
  copy('a', 'seconde');
  pass(1000);
  assert.equal(state.selection, 'seconde', 'la copie suivante se sélectionne de nouveau');
});

test('entre l’arrivée d’un résultat et son affichage, la commande demandée le vise déjà', () => {
  const { copy, remove, state } = board();
  copy('a', 'copie');
  pass(250);
  assert.equal(state.selection, 'copie');
  // Le résultat est arrivé, l’écran montre encore l’original.
  state.selection = 'a';
  state.fresh = true;
  remove();
  assert.deepEqual(state.log, []);
  state.selection = 'copie';
  pass(5 * frame);
  assert.deepEqual([state.log, state.reports], [[['supprimé', 'copie']], []]);
});

test('un objet choisi qui disparaît n’est pas un choix de la personne : le collage demandé avant se choisit quand même', () => {
  const { copy, move, queue, remove, state } = board();
  move('a', 1);
  copy('a', 'copie');
  // L’objet choisi vient d’être supprimé par quelqu’un d’autre : ce qui le visait est abandonné, avec un message.
  remove();
  queue.expect('');
  state.selection = '';
  pass(900);
  assert.deepEqual([state.log, state.selection, state.reports], [[['a', 1]], 'copie', ['selection']]);
});

test('une commande refusée sur place, ou qui ouvre une fenêtre, n’en fait annuler aucune autre', () => {
  const { move, queue, redo, state, undo } = board();
  move('a', 1);
  let asked = 0;
  // Supprimer une zone remplie n’écrit rien : une fenêtre demande quoi faire de son contenu.
  queue.request({ target: 'a', ready: () => !state.flights.size, run: () => { asked++; } });
  undo();
  pass(600);
  assert.deepEqual([asked, state.places.a, state.reports], [1, 1, ['refused']]);
  // Demandée ensuite, l’annulation vise bien le déplacement.
  undo();
  pass(600);
  assert.deepEqual([state.places.a, state.reports.length], [0, 1]);
  redo();
  pass(600);
  // Ce qui ne laisse jamais d’étape, comme un export, n’est pas visé.
  move('a', 5);
  queue.request({ kind: 'aside', ready: () => !state.flights.size, run: () => { asked++; } });
  undo();
  pass(900);
  assert.deepEqual([asked, state.places.a, state.reports.length], [2, 1, 1]);
});

test('une commande partie en retard et restée sans effet le dit ; partie aussitôt, la personne le voit', () => {
  const { move, queue, state } = board();
  queue.request({ ready: () => true, run: () => false });
  assert.deepEqual(state.reports, []);
  move('a', 1);
  queue.request({ ready: () => !state.flights.size, run: () => false });
  pass(600);
  assert.deepEqual(state.reports, ['unable']);
});

test('une étape touchée par une autre personne depuis l’appui n’est pas défaite', () => {
  const { move, queue, state } = board();
  const calm = () => !queue.open && !state.flights.size;
  const overtaken = new Set();
  const undone = [];
  const undo = () => queue.request({ kind: 'undo', ready: calm, lost: step => overtaken.has(step) ? 'object' : undefined, run: step => {
    undone.push(step);
    state.undo = state.undo.filter(({ order }) => order !== step);
  } });
  move('a', 1);
  move('b', 1);
  undo();
  undo();
  overtaken.add(2);
  pass(600);
  // La seconde vise la même étape : elle ne saute pas à la précédente.
  assert.deepEqual([undone, state.reports], [[], ['object', 'object']]);
  overtaken.clear();
  undo();
  assert.deepEqual(undone, [2]);
});

test('la file sait qu’une étape arrive, à annuler ou à rétablir', () => {
  const { move, queue, redo, state, undo } = board();
  assert.deepEqual([queue.acting, queue.undoing], [false, false]);
  move('a', 1);
  assert.deepEqual([queue.acting, queue.undoing], [true, false]);
  undo();
  assert.deepEqual([queue.acting, queue.undoing], [true, true]);
  pass(290);
  assert.deepEqual([queue.acting, queue.undoing], [false, true], 'plus rien à annuler');
  redo();
  assert.deepEqual([queue.acting, queue.undoing], [true, true]);
  pass(1000);
  assert.deepEqual([queue.acting, queue.undoing, state.places.a], [false, false, 1]);
});

/** Suite pseudo-aléatoire reproductible. */
const random = seed => () => { seed = seed * 48271 % 2147483647; return seed / 2147483647; };

/**
 * L’action exacte que chaque commande doit toucher : une annulation, la dernière action demandée avant elle qui n’est ni défaite ni
 * connue pour refusée ; un rétablissement, la dernière annulation, si rien n’a été fait depuis.
 */
function oracle() {
  const actions = [];
  const undone = [];
  return {
    act(action) { actions.push(action); undone.length = action.refused ? undone.length : 0; },
    undo() {
      while (actions.at(-1)?.refused && actions.at(-1).known) actions.pop();
      const action = actions.pop();
      if (action) undone.push(action);
      return action;
    },
    redo() {
      const action = undone.pop();
      if (action) actions.push(action);
      return action;
    },
  };
}

for (const [title, kinds, refusals] of [
  ['annuler et rétablir', ['move', 'move', 'move', 'undo', 'undo', 'redo'], 0],
  ['créer et changer un niveau pendant l’attente', ['move', 'create', 'level', 'undo', 'undo', 'redo'], 0],
  ['avec des refus', ['move', 'move', 'create', 'level', 'undo', 'undo'], 0.3],
]) {
  test(`au hasard, ${title} : chaque commande touche l’action visée, ou rien`, () => {
    for (let seed = 1; seed <= 400; seed++) {
      const next = random(seed);
      const lag = random(seed + 5000);
      const { state, queue, ...commands } = board(() => 50 + Math.floor(lag() * 80) * frame);
      const wanted = oracle();
      const asked = [];
      for (let index = 0; index < 40; index++) {
        const kind = kinds[Math.floor(next() * kinds.length)];
        const id = 'abc'[Math.floor(next() * 3)];
        // Une création passe devant ce qui attend, et prend place avant dans l’historique : ces croisements ont leurs essais plus haut.
        if (kind === 'create' && (state.held || queue.open || refusals === 0 && queue.size)) continue;
        if (kind === 'undo' || kind === 'redo') {
          const command = { kind, target: wanted[kind]() };
          asked.push(command);
          commands[kind]({ done: action => { command.did = action; } });
        } else {
          const action = { step: 2 ** index, refused: kind !== 'create' && next() < refusals };
          wanted.act(action);
          commands[kind](kind === 'create' ? 'note' + index : id, action.step, { refused: action.refused, known: () => { action.known = true; } });
        }
        pass(Math.floor(lag() * 30) * frame);
      }
      for (let turn = 0; turn < 20_000 && (queue.size || queue.open || state.flights.size); turn++) pass(frame);
      pass(100);
      assert.equal(queue.size, 0);
      for (const { did, kind, target } of asked) {
        assert.equal(did, target?.refused ? undefined : target?.step, `graine ${seed}, ${kind}`);
      }
      const missed = asked.filter(({ did, target }) => target && did === undefined);
      assert.deepEqual(state.reports, missed.map(() => 'refused'), `graine ${seed} : ce qui n’a pas eu lieu est annoncé`);
    }
  });
}

test('une commande n’attend pas l’image suivante quand l’écran peut montrer tout de suite ce que la personne vient de faire', () => {
  const [log, state] = [[], { fresh: false, own: true }];
  const queue = new CommandQueue({
    fresh: () => state.fresh, online: () => true, selection: () => 'a', tool: () => 'select', context: () => 'édition', calm: () => true,
    lastOrder: () => 0, steps: () => [], undone: () => undefined, report: reason => log.push(reason),
    // Comme un rendu immédiat : la file avance ensuite, une fois ses effets passés.
    catchUp: () => { if (state.own) state.fresh = true; },
  });
  const ask = name => queue.request({ target: 'a', ready: () => true, run: () => { log.push(name); state.fresh = false; } });
  ask('première');
  assert.deepEqual([log, state.fresh], [[], true], 'elle prend rang avant que l’écran change');
  queue.advance();
  ask('deuxième');
  ask('troisième');
  assert.deepEqual(log, ['première']);
  queue.advance();
  assert.deepEqual([log.at(-1), state.fresh], ['deuxième', false]);
  // Déjà retenue, la suivante laisse à l’image normale le temps de venir.
  pass(100);
  assert.deepEqual([log.at(-1), state.fresh], ['deuxième', false]);
  pass(100);
  assert.equal(log.at(-1), 'troisième');
  // Le changement d’une autre personne attend d’être vu.
  state.own = false;
  ask('quatrième');
  pass(500);
  assert.deepEqual([log.at(-1), queue.size], ['troisième', 1]);
  state.fresh = true;
  queue.advance();
  assert.equal(log.at(-1), 'quatrième');
  queue.dispose();
});

test('un rendu forcé pendant le départ d’un geste ne lui prend pas son étape : « Annuler » défait toujours le dernier', () => {
  const { state, queue, move, undo } = board();
  move('a', 1);
  move('a', 10, { reads: true });
  move('a', 100);
  move('a', 1000);
  // La deuxième poussée est partie, les deux suivantes attendent encore.
  pass(300);
  assert.deepEqual(state.log, [['a', 1], ['a', 10]]);
  undo(); undo();
  pass(3000);
  assert.equal(state.places.a, 11);
  assert.deepEqual(state.undo.map(({ step }) => step), [1, 10]);
  assert.deepEqual(state.reports, []);
  queue.dispose();
});

test('seules les écritures des autres, ou un auteur inconnu, retiennent un geste', () => {
  const changes = new ForeignChanges(10);
  changes.touch('a', 12);
  assert.equal(changes.since(['b', 'c'], 10), false);
  assert.equal(changes.since(['b', 'a'], 11), true);
  assert.equal(changes.since(['a'], 12), false);
  assert.deepEqual([changes.any(11), changes.any(12)], [true, false]);
  changes.reset(20);
  assert.equal(changes.since(['b'], 12), true);
  assert.equal(changes.since(['a'], 20), false);
});

test('après une reconnexion, seul ce qu’un autre a écrit depuis le geste compte', () => {
  const others = new ForeignChanges(10);
  others.touch('a', 11);
  others.miss('b', 20);
  others.reset(20);
  assert.equal(others.touched('a', 15), false, 'écrit avant le geste');
  assert.equal(others.touched('b', 15), true, 'manqué pendant la coupure');
  assert.equal(others.touched('c', 15), false, 'jamais écrit');
  others.touch('a', 21);
  assert.equal(others.touched('a', 15), true);
});
