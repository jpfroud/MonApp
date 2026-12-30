/**
 * Commandes demandées pendant un enregistrement : elles partent une à une, dans l’ordre des demandes, sur l’état laissé par la précédente.
 * La file n’essaie jamais une commande : elle attend que l’état la permette, puis la lance une seule fois.
 */

/** Sans progrès pendant ce temps, tout ce qui attend est abandonné et annoncé. */
export const commandPatience = 8000;

/**
 * Motif d’un abandon. `late` : attente trop longue. `selection` : la personne a choisi un autre objet. `context` : l’accès ou le mode du
 * tableau a changé. `object` : une autre personne a touché l’objet visé. `refused` et `unrestored` : l’action à annuler, ou l’annulation à
 * reprendre, n’a pas eu lieu. `unable` : partie après une attente, la commande n’a rien pu faire.
 */
export type DropReason = 'late' | 'missed' | 'selection' | 'context' | 'object' | 'refused' | 'unrestored' | 'unable';

export type QueuedCommand = {
  /**
   * `undo` et `redo` visent une étape précise. `aside` ne laisse pas d’étape : une annulation ne la vise jamais. `view` ouvre seulement un
   * panneau, et ne retient personne.
   */
  kind?: 'undo' | 'redo' | 'aside' | 'view';
  /** L’état permet-il cette commande ? Lu dans l’état partagé, à chaque passage. `step` : étape à annuler, 0 s’il n’y en a pas. */
  ready: (step: number) => boolean;
  /** `false` : elle n’a rien pu faire. */
  run: (step: number) => unknown;
  /** Sélection visée ; en choisir une autre abandonne la commande. */
  target?: string;
  /** Motif d’abandon propre à la commande. `step` : étape visée par une annulation. */
  lost?: (step: number) => DropReason | undefined;
  /** Nom d’une commande sans effet la seconde fois : redemandée aussitôt sur la même cible, elle n’attend qu’une fois. */
  once?: string;
  /** Répétition d’une touche tenue : s’ajoute à la commande qui attend déjà, au lieu de prendre rang. */
  joins?: (held: QueuedCommand) => boolean;
  /** Abandonnée après avoir attendu. */
  dropped?: (reason: DropReason) => void;
};

/** Geste terminé sur le canevas, qui modifie des objets existants. */
export type CanvasGesture = {
  ids: readonly string[];
  /** Objets que des zones prendront en plus au départ, relus à chaque passage : une note créée pendant l’attente peut s’y ajouter. */
  covers?: () => readonly string[];
  /** Part en un seul lot, ou se compare à l’état confirmé : plus aucune écriture ne doit être en route sur ces objets. */
  confirmed?: boolean | (() => boolean);
  /** Le geste ne touche que `ids`, sans leur groupe ni le contenu de leur zone. */
  alone?: boolean;
  /** Passe par la commande des zones en grille. Sans cela, il n’attend que le rangement qui déplace l’un de ses objets. */
  grid?: boolean;
  /** Texte saisi : la modification d’une autre personne ailleurs sur l’objet ne le perd pas. À `run` de vérifier que le texte est libre. */
  typed?: boolean;
} & Pick<QueuedCommand, 'once' | 'joins' | 'dropped'> & { run: () => unknown };

/** Écritures de la personne encore en route, vues du canevas. */
export type OwnWrites = {
  /** Un enregistrement en lot retient cet objet : même un texte doit attendre. */
  awaits: (objectId: string) => boolean;
  /** Une commande attend, ou le verrou de l’un de ces objets change : ce que l’écran interdit maintenant peut être permis à son tour. */
  settling: (ids: readonly string[]) => boolean;
  /** Révision de ce que la personne a sous les yeux. */
  revision: () => number;
  /** Une autre personne a-t-elle touché cet objet depuis cette révision ? */
  changedByOthers: (objectId: string, since: number) => boolean;
  /** Applique un geste dès que ses objets peuvent être écrits : tout de suite, le plus souvent. */
  apply: (gesture: CanvasGesture) => void;
  /** Rend à la personne un texte qui n’a pas pu être enregistré. `closing` : le champ où il s’écrivait se ferme à l’instant.
   * `writing` : la personne était dans le champ ; la suite de sa phrase rejoint ce texte, même après une pause. */
  returnText: (text: string, reason: DropReason, closing?: boolean, writing?: boolean) => void;
};

/** Suivi d’une action qui lit, attend ou enchaîne plusieurs écritures avant de prendre son numéro. */
export type OpenAction = {
  /** Les numéros pris pendant cet appel sont ceux de l’action. */
  write: <T>(write: () => T) => T;
  /** Terminée, réussie ou non. `nothing` : il n’y avait rien à changer, elle ne compte donc pas. */
  done: (nothing?: boolean) => void;
};

/** Ce que la personne regardait en demandant une action : son rang, le nombre de sélections qu’elle avait choisies jusque-là, et son outil. */
export type Origin = { at: number; choice: number; tool: string };

export type CommandEnvironment = {
  /** L’écran et l’historique affichés contiennent toutes les écritures de la personne. */
  fresh: () => boolean;
  /** Si l’écran n’est en retard que sur les changements de la personne elle-même, les montre aussitôt. */
  catchUp?: () => void;
  /** La connexion permet d’écrire ; une commande retenue n’est jamais tentée hors ligne. */
  online: () => boolean;
  selection: () => string;
  tool: () => string;
  /** Accès, mode privé, présentation : ce qui change le sens d’une commande. */
  context: () => string;
  /** Aucune écriture de la personne en vol dont l’étape reste à inscrire. */
  calm: () => boolean;
  /** Dernier numéro attribué à une action. */
  lastOrder: () => number;
  /** Numéros des étapes à annuler, de la plus ancienne à la plus récente. */
  steps: () => readonly number[];
  /** Cette étape a rejoint une suivante, et s’annule avec elle. */
  absorbed?: (order: number) => boolean;
  /** Sommet de la pile à rétablir. */
  undone: () => unknown;
  report: (reason: DropReason) => void;
  hidden?: () => boolean;
};

/** Une action de la personne, passée ou non par la file, depuis le dernier moment calme. */
type Action = Origin & {
  kind?: QueuedCommand['kind'];
  /** Numéros pris par elle ; ses étapes portent les mêmes. */
  orders: number[];
  /** Elle n’a rien trouvé à faire. */
  idle?: boolean;
  /** Rang auquel on a su qu’elle n’aurait pas lieu : refusée, abandonnée avant de partir, ou partie sans rien écrire. */
  failedAt?: number;
  /** Déjà annulée, ou déjà rétablie. */
  spent?: boolean;
  /** Étape que cette annulation défait, une fois partie. */
  step?: number;
  /** Sommet de la pile à rétablir, avant cette annulation. */
  undone?: unknown;
};

type Held = QueuedCommand & Action & {
  context: string;
  /** Étapes nées après la demande. */
  later: Set<number>;
  /** Sélection encore affichée, que la commande précédente vient de remplacer. */
  leaving?: string;
};

const pending = ({ failedAt, idle, spent }: Action) => failedAt === undefined && !idle && !spent;
const aiming = ({ kind }: Action) => kind === 'undo' || kind === 'redo';

export class CommandQueue {
  #held: Held[] = [];
  #views: Held[] = [];
  #actions: Action[] = [];
  #rank = 0;
  /** Sélections choisies par la personne elle-même : le résultat d’une commande n’en est pas une. */
  #choices = 0;
  #shown?: string;
  /** Sélection qu’une commande vient de poser et que l’écran ne montre pas encore. */
  #coming?: string;
  /** Numéros déjà rattachés à une action. */
  #seen = 0;
  /** Actions suivies par `begin` et pas encore terminées, avec le nombre de suivis ouverts. */
  #open = new Map<Action, number>();
  /** Commande en train de partir. */
  #running?: Held;
  /** Action suivie en train d’écrire. */
  #writing?: Action;
  #expiry?: ReturnType<typeof setTimeout>;
  #poll?: ReturnType<typeof setInterval>;
  #listeners = new Set<() => void>();
  /** Change à chaque commande retenue, partie ou abandonnée, et à chaque action suivie. */
  version = 0;
  environment: CommandEnvironment;

  constructor(environment: CommandEnvironment) { this.environment = environment; }

  /** Nombre de commandes retenues ; l’ouverture d’un panneau n’en est pas une. */
  get size() { return this.#held.length; }
  get waiting() { return this.#held.length + this.#views.length > 0; }
  /** Une action suivie par `begin` n’est pas terminée. */
  get open() { return this.#open.size > 0; }
  /** Demande de l’action qui part ou qui écrit ; hors de la file, ce que la personne regarde maintenant. À relever avant toute attente. */
  get origin(): Origin { return this.#writing ?? this.#running ?? this.#here(); }
  /** Une étape à annuler arrive : une action est en vol, ou retenue. */
  get acting() {
    this.#observe();
    return this.#actions.some(action => action.kind !== 'undo' && pending(action));
  }
  /**
   * Étape que viserait une annulation demandée maintenant ; 0 s’il n’y en a pas, l’infini si son action n’a pas encore de numéro. Un geste
   * qui attend sa réponse compte déjà, une étape qu’une annulation vise encore ne compte plus.
   */
  get next() {
    this.#observe();
    const { absorbed } = this.environment;
    const undos = this.#actions.filter(action => action.kind === 'undo' && pending(action));
    const taken = new Set(undos.map(({ step }) => step));
    const waiting = this.#actions.filter(action => action.kind !== 'undo' && pending(action)).flatMap(({ orders }) => orders.length ? orders : [Infinity]);
    const steps = [...new Set([...this.environment.steps(), ...waiting])].filter(order => !taken.has(order) && !absorbed?.(order)).sort((a, b) => b - a);
    return steps[undos.filter(({ step }) => step === undefined).length] ?? 0;
  }
  /** Une étape à rétablir arrive. */
  get undoing() { return this.#actions.some(action => action.kind === 'undo' && pending(action)); }

  subscribe = (listener: () => void) => {
    this.#listeners.add(listener);
    return () => { this.#listeners.delete(listener); };
  };

  /** Agit tout de suite si l’état le permet et que rien n’attend ; sinon prend rang. Rend de quoi y renoncer : faux si elle est déjà partie. */
  request(command: QueuedCommand): () => boolean {
    const parent = this.#running?.kind === 'view' ? undefined : this.#running;
    if (this.#writing || parent && this.environment.fresh() && command.ready(this.#top())) { command.run(this.#top()); return () => false; }
    if (parent) {
      // Une commande lancée par une autre en fait partie : celle-ci reprend sa place en tête, aux conditions de celle qu’elle a lancée.
      const { ready, run, target, lost } = command;
      Object.assign(parent, { ready, run, target, lost });
      this.#held.unshift(parent);
      return () => this.#withdraw(parent);
    }
    this.#observe();
    const last = this.#held.at(-1);
    if (last && (command.joins?.(last) || command.once !== undefined && last.once === command.once && last.target === command.target)) {
      return () => this.#withdraw(last);
    }
    this.#rank++;
    const held: Held = { ...command, ...this.#here(), orders: [], context: this.environment.context(), later: new Set() };
    // Demandée entre l’arrivée d’un résultat et son affichage : elle le vise déjà.
    if (this.#coming !== undefined && held.target === this.#shown) this.#aimAt(held, this.#coming);
    const view = command.kind === 'view';
    if (!view && command.kind !== 'aside') this.#actions.push(held);
    const step = command.kind === 'undo' ? this.#top() : 0;
    if ((view || !last) && held.leaving === undefined && this.environment.fresh() && command.ready(step)) {
      this.#start(held, step);
      if (this.#held[0] !== held) return () => false;
    } else (view ? this.#views : this.#held).push(held);
    if (this.#poll === undefined) this.#watch();
    this.#changed();
    this.catchUp();
    return () => this.#withdraw(held);
  }

  /** Une commande donnée juste après une autre part de ce que celle-ci vient de changer, même si l’image suivante n’est pas encore venue. */
  catchUp() {
    if (!this.environment.fresh()) this.environment.catchUp?.();
  }

  /** Le serveur a refusé l’action de ce numéro : une annulation demandée ensuite visera la précédente. */
  refuse(order: number) {
    this.#observe();
    const action = this.#actions.find(({ orders }) => orders.includes(order));
    if (action) action.failedAt ??= ++this.#rank;
  }

  /**
   * L’action de ce numéro vient d’être refusée et recommence : elle garde son rang, et une annulation déjà demandée la vise encore.
   * Si rien n’est écrit d’ici `done`, elle est refusée pour de bon.
   */
  again(order: number): OpenAction {
    this.#observe();
    const action = this.#actions.find(({ orders }) => orders.includes(order));
    if (!action) return this.begin();
    action.orders = action.orders.filter(taken => taken !== order);
    action.failedAt = undefined;
    return this.#follow(action);
  }

  /** Pareil, quand elle recommence aussitôt. */
  retry<Result>(order: number, write: () => Result): Result {
    const action = this.again(order);
    try { return action.write(write); } finally { action.done(); }
  }

  /**
   * Suit une action qui prendra son numéro plus tard : celle qui est en train de partir ou d’écrire, sinon une action qui n’attend pas
   * la file. À appeler dès la demande, avant toute attente.
   */
  begin(): OpenAction {
    this.#observe();
    return this.#follow(this.#writing ?? this.#running ?? this.#add());
  }

  #follow(action: Action): OpenAction {
    this.#open.set(action, (this.#open.get(action) ?? 0) + 1);
    this.#changed();
    let open = true;
    return {
      write: write => {
        if (this.#running || this.#writing) return write();
        this.#observe();
        this.#writing = action;
        try { return write(); }
        finally {
          this.#writing = undefined;
          this.#number(action);
        }
      },
      done: nothing => {
        const others = (this.#open.get(action) ?? 0) - 1;
        if (!open || others < 0) return;
        open = false;
        if (others) { this.#open.set(action, others); return; }
        this.#open.delete(action);
        if (action.kind !== 'undo' && !action.orders.length) {
          if (nothing) action.idle = true;
          else action.failedAt ??= ++this.#rank;
        }
        this.#changed();
      },
    };
  }

  /** Suit une action asynchrone de bout en bout. */
  track<Args extends unknown[], Result>(run: (action: OpenAction, ...args: Args) => Promise<Result>) {
    return async (...args: Args) => {
      const action = this.begin();
      try { return await run(action, ...args); } finally { action.done(); }
    };
  }

  /** La personne a-t-elle choisi autre chose ? `drawn` : après un rendu, plus aucun changement de sélection n’est attendu. */
  look(drawn = false) {
    const selection = this.environment.selection();
    if (selection !== this.#shown) {
      if (this.#shown !== undefined && selection !== this.#coming) this.#choices++;
      this.#shown = selection;
      this.#coming = undefined;
    } else if (drawn) this.#coming = undefined;
  }

  /** La personne ne veut rien de choisi, alors que rien ne l’était : un choix aussi, que l’écran ne montre pas. */
  chooseNothing() {
    this.look();
    this.#choices++;
  }

  /** La sélection va changer d’elle-même, parce qu’un objet a disparu : ce n’est pas un choix de la personne. */
  expect(to: string) {
    this.look();
    this.#coming = to;
  }

  /** Rien d’autre choisi depuis cette demande ? Sinon, son résultat ne remplace pas ce que la personne a choisi depuis. */
  still({ choice }: Origin) {
    this.look();
    return choice === this.#choices;
  }

  /** Cette action remplace elle-même la sélection affichée : les commandes demandées après elle visent son résultat. */
  follow(to: string, { at }: Origin = this.origin) {
    this.look();
    const from = this.#coming ?? this.#shown;
    if (from === to) return;
    this.#coming = to;
    for (const held of [...this.#held, ...this.#views]) if (held.at > at && held.target === from) this.#aimAt(held, to);
  }

  #aimAt(held: Held, target: string) {
    held.leaving = this.#shown;
    held.target = target;
  }

  /** Après chaque rendu, et à intervalle court tant que quelque chose attend. Un seul départ par passage : son effet doit s’afficher d’abord. */
  advance() {
    if (this.#running) return;
    this.#observe();
    for (const view of [...this.#views]) {
      const wait = this.#wait(view);
      if (wait === true || !wait && !view.ready(0)) continue;
      if (wait) { this.#drop([view], wait); continue; }
      this.#views = this.#views.filter(held => held !== view);
      this.#depart(view, 0);
    }
    for (let held = this.#held[0]; held; held = this.#held[0]) {
      const wait = this.#wait(held);
      if (wait === true) return;
      if (wait) { this.#drop([held], wait); continue; }
      const { aimed, step } = this.#aim(held);
      const overtaken = aiming(held) && step && !held.idle ? held.lost?.(step) : undefined;
      if (overtaken) { this.#drop([held], overtaken); continue; }
      if (!this.environment.online() || !held.ready(step)) return;
      if (aimed && !step) { aimed.spent = true; this.#drop([held], held.kind === 'redo' ? 'unrestored' : 'refused'); continue; }
      if (aimed && (held.kind === 'redo' || this.#steps(aimed).length < 2)) aimed.spent = true;
      this.#held.shift();
      if (!held.idle) this.#depart(held, step);
      if (this.#held.length) this.#watch();
      this.#changed();
      break;
    }
    if (!this.waiting) this.#rest();
  }

  /** Motif d’abandon, ou `true` tant que l’écran ne montre pas encore ce que la commande vise. */
  #wait(held: Held): DropReason | true | undefined {
    const { context, fresh, selection } = this.environment;
    const reason = held.context !== context() ? 'context' : aiming(held) ? undefined : held.lost?.(0);
    if (reason) return reason;
    if (!fresh()) return true;
    if (held.target === undefined || held.target === selection()) { held.leaving = undefined; return undefined; }
    return held.leaving === selection() || 'selection';
  }

  /** Départ après une attente : si la commande n’a rien pu faire, la personne doit l’apprendre. */
  #depart(held: Held, step: number) {
    if (this.#start(held, step) === false) this.environment.report('unable');
    this.#changed();
  }

  /** Le tableau se ferme : plus rien ne partira. */
  dispose() {
    this.#held = [];
    this.#views = [];
    this.#actions = [];
    this.#open.clear();
    this.#rest();
  }

  #here(): Origin {
    this.look();
    return { at: this.#rank, choice: this.#choices, tool: this.environment.tool() };
  }

  #add() {
    this.#rank++;
    const action: Action = { ...this.#here(), orders: [] };
    this.#actions.push(action);
    return action;
  }

  /** Rattache à cette action les numéros apparus depuis le dernier passage. */
  #number(action: Action, last = this.environment.lastOrder()) {
    while (this.#seen < last) {
      action.orders.push(++this.#seen);
      for (const held of this.#held) if (held.at < action.at) held.later.add(this.#seen);
    }
  }

  /**
   * Un numéro inconnu vient d’une action qui n’est pas passée par la file, ou de la commande en train de partir, si un rendu relit la file
   * avant qu’elle ait fini : l’étape reste la sienne, à son rang, sinon une annulation déjà demandée en viserait une autre.
   */
  #observe() {
    const own = this.#writing ?? (this.#running?.kind === 'view' ? undefined : this.#running);
    while (this.#seen < this.environment.lastOrder()) this.#number(own ?? this.#add(), this.#seen + 1);
    if (!this.#running && !this.#open.size && !this.#held.length && this.environment.calm()) this.#actions = [];
  }

  #steps({ orders }: Action) { return this.environment.steps().filter(order => orders.includes(order)); }

  /** Dernière étape, hors celles nées après la demande. */
  #top(later?: ReadonlySet<number>) { return this.environment.steps().filter(order => !later?.has(order)).at(-1) ?? 0; }

  /**
   * À son tour, une annulation défait la dernière action demandée avant elle et que rien n’a encore défaite ; un rétablissement reprend
   * de même la dernière annulation. Si cette action n’a pas été enregistrée, `step` vaut 0 : une autre serait touchée à sa place.
   */
  #aim(held: Held): { aimed?: Action; step: number } {
    const { at, kind, later } = held;
    if (!aiming(held)) return { step: 0 };
    // Un échec connu avant l’appui ne compte pas ; après, la personne visait bien cette action.
    const before = this.#actions.filter(action => action.at < at && !action.idle && !(action.failedAt! < at)
      && !(action.orders.length && this.environment.absorbed && action.orders.every(this.environment.absorbed)));
    const aimed = before.filter(action => !action.spent && (action.kind === 'undo') === (kind === 'redo')).at(-1);
    if (kind === 'undo') return aimed ? { aimed, step: this.#steps(aimed).at(-1) ?? 0 } : { step: this.#top(later) };
    if (!aimed) return { step: 1 };
    // Une action demandée entre les deux a vidé la pile : il n’y a plus rien à rétablir.
    held.idle = before.some(action => !action.kind && action.at > aimed.at && action.failedAt === undefined);
    const top = this.environment.undone();
    return { aimed, step: held.idle || aimed.failedAt === undefined && top !== undefined && top !== aimed.undone ? 1 : 0 };
  }

  #start(held: Held, step: number) {
    if (held.kind === 'undo') held.step = step;
    held.undone = this.environment.undone();
    const outer = this.#running;
    this.#running = held;
    let done: unknown;
    try { done = held.run(step); } finally { this.#running = outer; }
    this.#number(held);
    if (this.#held[0] === held) return;
    // Rien à annuler, ou rien à rétablir : elle ne compte pas.
    if (held.kind === 'undo') held.idle = !step;
    else if (held.kind === 'redo' && held.undone === undefined) held.idle = true;
    // Refusée sur place, ou une fenêtre s’est ouverte : l’annulation demandée avant de le savoir visait bien cette commande.
    else if (!held.orders.length && !this.#open.has(held)) held.failedAt = ++this.#rank;
    return done;
  }

  /** La personne renonce à une commande qui attend encore : elle n’aura pas lieu, et il n’y a rien à annoncer. */
  #withdraw(held: Held) {
    if (![...this.#held, ...this.#views].includes(held)) return false;
    this.#remove([held]);
    this.#changed();
    return true;
  }

  #remove(gone: readonly Held[]) {
    for (const held of gone) held.failedAt = ++this.#rank;
    this.#held = this.#held.filter(held => !gone.includes(held));
    this.#views = this.#views.filter(view => !gone.includes(view));
    if (!this.waiting) this.#rest();
  }

  #drop(dropped: Held[], reason: DropReason) {
    this.#remove(dropped);
    this.environment.report(reason);
    for (const held of dropped) held.dropped?.(reason);
    this.#changed();
  }

  #watch() {
    this.#rest();
    this.#expiry = setTimeout(() => {
      if (this.environment.hidden?.()) { this.#watch(); return; }
      this.#rest();
      if (this.waiting) this.#drop([...this.#held, ...this.#views], 'late');
    }, commandPatience);
    // La fin d’une requête ne provoque pas toujours un rendu. L’image, elle, vient en quelques millisecondes, sauf si le navigateur la retient.
    let late = 0;
    this.#poll = setInterval(() => {
      late = this.environment.fresh() ? 0 : late + 1;
      if (late > 2) this.catchUp();
      this.advance();
    }, 50);
  }

  #rest() {
    clearTimeout(this.#expiry);
    clearInterval(this.#poll);
    this.#poll = undefined;
  }

  #changed() {
    this.version++;
    for (const listener of [...this.#listeners]) listener();
  }
}
