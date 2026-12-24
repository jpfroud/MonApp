/**
 * Moins d’allers-retours vers la base, sans changer une requête ni l’ordre des écritures (lot 44, étape A).
 *
 * Dans une transaction :
 * — BEGIN et les écritures attendent, puis partent avec la première lecture ou avec COMMIT ;
 * — les lectures prévues (foresight.mjs) partent avec celle qui est demandée, et une lecture déjà faite n’est pas refaite
 *   tant qu’aucune écriture n’a pu la changer (footprint.mjs) ;
 * — si une instruction envoyée en retard est refusée, la transaction est annulée et le travail rejoué, une instruction à la fois :
 *   chaque refus retrouve sa place, son message et sa réponse.
 * Hors transaction, seules les lectures d’un même appel synchrone du stockage se groupent.
 * Rien ne survit à la transaction ni à l’appel : aucun droit lu n’en sert un autre.
 *
 * Une lecture resservie n’est exacte que si personne d’autre n’écrit pendant la transaction : `engine.exclusive` l’affirme (verrou
 * d’écriture unique pris avec BEGIN, ou instantané fixe). Le jour où ce verrou se partage, les droits devront se relire.
 */
import { Foresight } from './foresight.mjs';

const kept = 2000; // Lignes d’une lecture ordinaire gardées pour une relecture.

const keyOf = args => {
  for (const value of args) if (value !== null && typeof value !== 'string' && !Number.isFinite(value)) return undefined;
  return JSON.stringify(args);
};

export class RoundTrips {
  #engine; #footprints; #active = false; #queue = []; #groups = new Map(); #late; #marks = []; #sent = false; #wrote = false; #foresight; #calling = false; #plans = new Map(); #plainly = false;
  /**
   * `engine` : `send(steps)` joue des étapes en un aller-retour et rend un résultat par étape ; `leave(steps)` n’attend pas la réponse ;
   * `refused(error)` : la base a sûrement refusé, et rien n’est resté ; faux pour une liaison perdue, dont le sort est inconnu ;
   * `ending(error)` : le refus vient de COMMIT lui-même, donc à sa place ;
   * `step(sql, args)` prépare une lecture prévue ; `footprints()` décrit le schéma ; `size(result)` compte les lignes, `rows(step, result, limit)` rend les premières.
   */
  constructor(engine) {
    if (engine.exclusive !== true) throw new TypeError('Resservir une lecture demande un seul écrivain à la fois.');
    this.#engine = engine;
  }
  get active() { return this.#active; }
  /** Vrai quand une lecture peut se grouper : dans une transaction, ou pendant un appel du stockage. */
  get reading() { return this.#active || this.#calling && !this.#plainly; }

  /** Un schéma changé rend les plans caducs : ils nomment ses tables. */
  #observe() {
    const footprints = this.#engine.footprints();
    if (footprints !== this.#footprints) this.#plans = new Map();
    this.#footprints = footprints;
  }

  /** Un appel synchrone du stockage, dont les arguments annoncent les lectures. */
  call(name, args, work) {
    if (this.#active || this.#calling) { if (!this.#plainly) this.#foresight?.within(name, args); return work(); }
    this.#calling = true;
    this.#late = undefined;
    this.#observe();
    this.#foresight = new Foresight(name, args, this.#plans);
    try { return work(); }
    finally {
      this.#calling = false;
      this.#foresight.end();
      this.#foresight = undefined;
      this.#groups.clear();
    }
  }

  /** `plain` joue le même travail une instruction à la fois. */
  transact(work, { begin, commit, rollback, plain }) {
    this.#active = true;
    this.#observe();
    this.#late = undefined;
    this.#sent = this.#wrote = false;
    this.#queue = [begin];
    this.#groups.clear();
    this.#foresight?.restart();
    try {
      const result = work();
      if (this.#late) throw this.#late.lost ?? this.#late;
      if (this.#wrote) this.#send([{ ...commit, kind: 'close' }]);
      else this.#engine.leave([commit]); // Une transaction qui n’a fait que lire n’attend pas sa fin.
      this.#engine.ended(true);
      return result;
    } catch (error) {
      try { if (!this.#late) this.#settle(0); } catch { /* Le travail est rejoué. */ }
      this.#queue = [];
      this.#engine.leave([rollback]);
      this.#engine.ended(false);
      if (!this.#late) throw error;
      // Une liaison perdue pendant COMMIT a pu tout enregistrer : rejouer écrirait deux fois.
      if (this.#late.lost) throw this.#late.lost;
      this.#engine.replayed?.(this.#late);
    } finally {
      this.#active = false;
      this.#queue = [];
      this.#groups.clear();
      this.#marks = [];
      this.#late = undefined;
      this.#foresight?.restart();
    }
    this.#plainly = true;
    try { return plain(); } finally { this.#plainly = false; }
  }
  /** Ce que cette couche ne sait pas retarder (schéma, réglages) : le travail reprend en mode simple. */
  give() { this.#late ??= new Error('Transaction à rejouer une instruction à la fois'); throw this.#late; }

  /** Avant d’abandonner des écritures encore en attente : si l’une aurait été refusée, son refus passait avant l’erreur qui les annule. */
  #settle(from) { if (this.#queue.slice(from).some(step => step.receive)) this.#send([]); }

  /** Envoie ce qui attendait puis `steps` ; les lectures au-delà de `asked` sont des prévisions. */
  #send(steps, asked = steps.length) {
    if (this.#late) throw this.#late.lost ?? this.#late;
    const waiting = this.#queue;
    this.#queue = [];
    const alone = !waiting.some(step => step.kind !== 'open');
    let results;
    // Un refus de l’instruction attendue, partie seule, est le sien : l’appelant le reçoit comme avant.
    try { results = this.#engine.send([...waiting, ...steps], { alone: alone && steps.length === 1, first: !this.#sent }); }
    catch (error) {
      if (asked < steps.length) this.#plans.clear(); // Une prévision refusée ne se retente pas à chaque appel.
      if (!this.#engine.refused(error)) this.#late = Object.assign(new Error('Liaison perdue'), { lost: error });
      else if (this.#active && !this.#engine.ending?.(error) && !(alone && steps.length === 1 && steps[0].kind !== 'close')) this.#late = error;
      throw error;
    } finally { this.#sent = true; }
    for (const [index, step] of waiting.entries()) if (step.receive) step.receive(results[index]);
    const answers = results.slice(waiting.length);
    steps.forEach((step, index) => {
      if (step.kind) return;
      this.#remember(step, answers[index], index < asked ? kept : Infinity);
      this.#foresight?.answered(step, limit => this.#engine.rows(step, answers[index], limit));
    });
    return answers;
  }
  #group(sql) {
    let group = this.#groups.get(sql);
    if (!group) this.#groups.set(sql, group = { read: this.#footprints.read(sql), entries: new Map(), indexes: new Map() });
    return group;
  }
  #remember(step, result, limit) {
    const group = this.#group(step.sql);
    const key = group.read.keep ? keyOf(step.args) : undefined;
    if (key === undefined || this.#engine.size(result) > limit) return;
    group.entries.set(key, { args: step.args, result, origin: step.origin, foreseen: step.foreseen });
    for (const [rank, index] of group.indexes) {
      const same = index.get(step.args[rank]);
      if (same) same.add(key); else index.set(step.args[rank], new Set([key]));
    }
  }
  #recall(step) {
    const group = this.#groups.get(step.sql);
    const key = group?.entries.size ? keyOf(step.args) : undefined;
    return key === undefined ? undefined : group.entries.get(key);
  }
  #forget(step) {
    for (const group of this.#groups.values()) {
      if (!group.entries.size) continue;
      const relation = this.#footprints.relation(group.read, step.sql);
      if (relation === false) continue;
      const drop = key => { const entry = group.entries.get(key); if (entry?.origin) this.#foresight?.forgotten(entry.origin); group.entries.delete(key); };
      if (relation === true || relation.some(([, at]) => typeof step.args[at] !== 'string')) { for (const key of group.entries.keys()) drop(key); group.indexes.clear(); continue; }
      for (const [rank, at] of relation) {
        let index = group.indexes.get(rank);
        if (!index) {
          index = new Map();
          for (const [key, { args }] of group.entries) { const same = index.get(args[rank]); if (same) same.add(key); else index.set(args[rank], new Set([key])); }
          group.indexes.set(rank, index);
        }
        // Une valeur qui n’est pas un texte se compare autrement en SQL : elle ne protège rien.
        for (const [value, keys] of index) if (typeof value !== 'string') { for (const key of keys) drop(key); index.delete(value); }
        for (const key of index.get(step.args[at]) ?? []) drop(key);
        index.delete(step.args[at]);
      }
    }
  }

  read(step) {
    if (this.#late) throw this.#late.lost ?? this.#late;
    const known = this.#recall(step);
    if (known) {
      if (this.#engine.reused) this.#engine.reused(step, known.result);
      if (known.foreseen) { this.#foresight?.served(known.origin); known.foreseen = undefined; }
      return known.result;
    }
    const origin = this.#footprints.read(step.sql).keep ? this.#foresight?.asking(step) : undefined;
    const steps = this.#together([{ ...step, origin }]);
    if (this.#active || steps.length === 1) return this.#send(steps, 1)[0];
    // Hors transaction, une prévision refusée ne coûte que son plan.
    try { return this.#send(steps, 1)[0]; }
    catch (error) {
      if (!this.#engine.refused(error)) throw error;
      return this.#send([step], 1)[0];
    }
  }
  /** Ajoute à ce qui part les lectures prévues qui manquent encore. */
  #together(steps) {
    const keys = new Set(steps.map(step => `${step.sql}\0${keyOf(step.args)}`));
    for (const { origin, sql, args } of this.#foresight?.next() ?? []) {
      const key = `${sql}\0${keyOf(args)}`;
      if (keys.has(key) || this.#groups.get(sql)?.entries.has(keyOf(args))) continue;
      keys.add(key);
      steps.push({ ...this.#engine.step(sql, args), origin, foreseen: true });
    }
    return steps;
  }
  /** Rend tout de suite ; le nombre de lignes changées, s’il est demandé, fait partir ce qui attend. */
  write(step) {
    if (this.#late) throw this.#late.lost ?? this.#late;
    this.#forget(step);
    this.#wrote = true;
    let result;
    let known = false;
    this.#queue.push({ ...step, receive: value => { result = value; known = true; } });
    return () => { if (!known) this.#send([]); return result; };
  }
  /** Une écriture qui rend des lignes (RETURNING) attend sa réponse. */
  writeAndRead(step) {
    if (this.#late) throw this.#late.lost ?? this.#late;
    this.#forget(step);
    this.#wrote = true;
    return this.#send([{ ...step, kind: 'write' }])[0];
  }
  /** Une écriture hors transaction va partir, réussie ou non, et d’autres écrivent aussi : tout se relira. */
  written() { this.#groups.clear(); this.#foresight?.restart(); }
  savepoint(name, step) { if (this.#late) throw this.#late.lost ?? this.#late; this.#queue.push({ ...step, mark: name }); this.#marks.push(name); }
  release(name, step) {
    if (this.#late) throw this.#late.lost ?? this.#late;
    this.#marks.length = Math.max(0, this.#marks.lastIndexOf(name));
    this.#queue.push(step);
  }
  rollbackTo(name, step) {
    if (this.#late) throw this.#late.lost ?? this.#late;
    this.#settle(this.#queue.findLastIndex(item => item.mark === name) + 1);
    this.#groups.clear();
    this.#marks.length = this.#marks.lastIndexOf(name) + 1;
    const at = this.#queue.findLastIndex(item => item.mark === name);
    // Rien n’est parti depuis le point de reprise : ce qui attendait s’oublie.
    if (at >= 0) { this.#queue.length = at + 1; return; }
    this.#queue = this.#queue.filter(item => item.kind === 'open');
    this.#queue.push(step);
  }
}
