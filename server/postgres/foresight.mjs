/**
 * Prévoit les lectures d’une méthode du stockage, pour qu’elles partent ensemble (lot 44, étape A).
 *
 * Chaque appel laisse un plan : la requête, et d’où vient chacune de ses valeurs — un argument de la méthode (« 2.objectId »),
 * un champ de chaque élément d’une liste, ou une colonne d’une lecture précédente. L’appel suivant remplit ce plan avec ses propres valeurs.
 * Un plan ne garde ni identifiant, ni droit : seulement la place d’où vient une valeur, ou un mot court en minuscules (`fixed`), presque toujours écrit dans le code ; un mot saisi qui y ressemble ne sert qu’à une lecture de trop. Une prévision fausse coûte une lecture inutile, jamais un autre résultat.
 */
const longest = 160; // Lectures prévues par plan.
const labels = 400;
const listed = 1000; // Lignes d’une lecture prises comme une liste.
const patience = 12; // Appels de suite où une lecture prévue n’a pas servi avant de l’oublier.
const token = /^[\w:.@+=-]{1,128}$/u; // Un identifiant, pas une phrase.
const fixed = /^[a-z][a-z_-]{0,23}$/u; // Une constante du code, comme « object ».
const counter = /(?:revision|generation|version|ordinal|_id|Id)$/u;
const clock = 1e12; // Au-delà, un nombre est une heure en millisecondes.
const whole = null; // Élément d’une valeur qui n’appartient à aucune liste.

/** Un élément de liste, et non une valeur seule ni une demande d’un envoi groupé. */
const ofList = element => element !== whole && !(typeof element === 'string' && element.startsWith('@'));

/** `plans` appartient à une connexion et à un état de son schéma. */
function planOf(plans, label) {
  let plan = plans.get(label);
  if (plan) plans.delete(label);
  else plan = { templates: new Map(), sources: new Map(), next: 0 };
  plans.set(label, plan);
  if (plans.size > labels) plans.delete(plans.keys().next().value);
  return plan;
}
/** Le même geste sur un autre genre d’objet lit autre chose : le genre fait partie du nom. */
function kindsOf(args) {
  const kinds = [];
  for (const argument of args) {
    const value = Array.isArray(argument) ? argument[0] : argument;
    if (value === null || typeof value !== 'object') continue;
    for (const kind of [value.kind, value.type, value.object?.type]) if (typeof kind === 'string' && fixed.test(kind)) kinds.push(kind);
    if (value.patch && typeof value.patch === 'object') kinds.push(...Object.keys(value.patch).filter(name => /^[a-zA-Z]{1,32}$/u.test(name)).slice(0, 3));
  }
  return kinds.join();
}

export class Foresight {
  #opened = false; // Vrai quand le code a lui-même commencé à parcourir une liste : ses contrôles de droits sont derrière lui.
  #plan; #facts = new Map(); #values = new Map(); #asked = new Set(); #counts = new Map(); #stale = new Map(); #sourced = new Set(); #reasked = new Map(); #regrouped = new Map(); #tick = 0;
  constructor(name, args, plans) {
    this.#plan = planOf(plans, `${name} ${kindsOf(args)}`);
    args.forEach((value, index) => this.#walk(value, String(index), whole, 0));
  }
  /** Une méthode appelée pendant l’appel, comme chaque demande d’un envoi groupé : ses arguments forment un élément à part. */
  within(name, args) {
    const element = `@${name} ${this.#tick++}`;
    args.forEach((value, index) => this.#walk(value, `${name}(${index})`, element, 0));
  }
  /** Une transaction commence : ce qui a été lu avant elle se relira. */
  restart() { this.#asked.clear(); this.#sourced.clear(); this.#stale.clear(); this.#reasked.clear(); }

  #walk(value, path, element, depth) {
    if (typeof value === 'string') { if (token.test(value)) this.#fact(path, element, value); return; }
    if (value === null || typeof value !== 'object' || depth > 3 || ArrayBuffer.isView(value)) return;
    if (Array.isArray(value)) {
      if (element === whole) for (let index = 0; index < Math.min(value.length, 1000); index++) this.#walk(value[index], `${path}[]`, index, depth + 1);
      return;
    }
    if (Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null) return;
    for (const key of Object.keys(value).slice(0, 60)) this.#walk(value[key], `${path}.${key}`, element, depth + 1);
  }
  #fact(path, element, value) {
    let elements = this.#facts.get(path);
    if (!elements) this.#facts.set(path, elements = new Map());
    elements.set(element, value);
    let sources = this.#values.get(value);
    if (!sources) this.#values.set(value, sources = new Map());
    if (!sources.has(element)) sources.set(element, path); // La première origine l’emporte : un argument avant une colonne.
  }

  /** L’heure prise par le code sert souvent à toutes les lectures d’une boucle : la première la donne aux suivantes. */
  #moment(value) {
    this.#fact('now', whole, value);
    return this.#values.get(value);
  }
  /** D’où viennent les valeurs d’une lecture ; undefined si l’une est inconnue. */
  #recognize(sql, args) {
    const found = [];
    let constant = false;
    for (const value of args) {
      let sources = this.#values.get(value);
      let prefix = '';
      if (!sources && typeof value === 'string') {
        prefix = /^:[a-z-]+:/u.exec(value)?.[0] ?? '';
        if (prefix) sources = this.#values.get(value.slice(prefix.length));
      }
      if (sources) { found.push({ sources, prefix }); continue; }
      if (typeof value === 'number' && value > clock) { found.push({ sources: this.#moment(value), prefix: '' }); continue; }
      if (value !== null && value !== 0 && value !== 1 && !(typeof value === 'string' && fixed.test(value))) return undefined;
      constant = true;
      found.push({ value });
    }
    // Toutes les valeurs parlent du même élément d’une liste, ou d’aucun.
    let element = whole;
    for (const { sources } of found) if (sources && !sources.has(whole)) {
      element = [...sources.keys()].find(one => found.every(item => !item.sources || item.sources.has(whole) || item.sources.has(one)));
      if (element === undefined) return undefined;
      break;
    }
    const slots = found.map(({ sources, prefix, value }) => !sources ? { value }
      : sources.has(element) && element !== whole ? { path: sources.get(element), prefix, each: true } : { path: sources.get(whole), prefix, each: false });
    const repeated = slots.some(({ path, each }, index) => each && element !== whole && [...found[index].sources].some(([other, from]) => other !== element && from === path));
    return { slots, element, constant, repeated, key: `${sql}\0${JSON.stringify(slots)}` };
  }

  /** Une lecture est demandée : le plan l’apprend, et ses pareilles peuvent partir avec elle. */
  asking({ sql, args }) {
    const known = this.#recognize(sql, args);
    if (!known) return this.#source(sql);
    const { templates } = this.#plan;
    let template = templates.get(known.key);
    if (!template) {
      if (templates.size >= longest) return this.#source(sql);
      templates.set(known.key, template = { id: this.#plan.next++, key: known.key, sql, slots: known.slots, each: known.slots.some(slot => slot.each), seen: 0, constant: known.constant, idle: 0, followers: new Set() });
    }
    template.seen++;
    if (ofList(known.element)) this.#opened = true;
    // Ce qu’une écriture a rendu périmé ne se relit que si le code le redemande ; alors, tout ensemble.
    if (this.#stale.has(template)) this.#again(template, known);
    this.#asked.add(`${template.id} ${known.element}`);
    const origin = { template, element: known.element };
    this.served(origin);
    return origin;
  }
  /** Relit ce qui était périmé, avec ce que les appels précédents relisaient juste après. */
  #again(template, { element, repeated }) {
    const { at } = this.#stale.get(template);
    for (const [earlier, asked] of this.#reasked) if (at < asked) earlier.followers.add(template);
    // Deux demandes d’un envoi citent le même objet : la seconde relit sa ligne, pas celles que les autres viennent d’écrire.
    if (repeated) {
      for (const one of [template, ...template.followers]) if (this.#stale.has(one)) this.#asked.delete(`${one.id} ${element}`);
      this.#reasked.set(template, this.#tick++);
      return;
    }
    for (const one of [template, ...template.followers]) {
      const marks = this.#stale.get(one)?.marks;
      if (!marks) continue;
      this.#stale.delete(one);
      // Une boucle qui périme à chaque tour ce qu’elle vient de relire ne relit plus tout : ce serait un coût au carré.
      const used = this.#counts.get(one)?.used ?? 0;
      const before = this.#regrouped.get(one);
      const wasted = before && (used - before.used) * 4 < before.size ? before.wasted + 1 : 0;
      this.#regrouped.set(one, { used, size: marks.size, wasted });
      if (wasted > 3) continue;
      for (const mark of marks) this.#asked.delete(mark);
    }
    this.#reasked.set(template, this.#tick++);
  }
  /** Une lecture que le plan ne sait pas prévoir, par une empreinte par exemple, dit quand même d’où viennent les valeurs suivantes. */
  #source(sql) {
    const { sources } = this.#plan;
    if (!sources.has(sql) && sources.size >= longest) return undefined;
    if (!sources.has(sql)) sources.set(sql, `s${sources.size}`);
    const id = sources.get(sql);
    if (this.#sourced.has(id)) return undefined; // La même requête avec d’autres valeurs parle d’autre chose.
    this.#sourced.add(id);
    return { template: { id }, element: whole, blind: true };
  }
  forgotten({ template, element, blind }) {
    if (blind) return;
    if (!this.#stale.has(template)) this.#stale.set(template, { marks: new Set() });
    const stale = this.#stale.get(template);
    stale.marks.add(`${template.id} ${element}`);
    stale.at = this.#tick++;
  }
  /** Une lecture vient de recevoir sa réponse ; `rows` rend ses premières lignes. */
  answered({ origin }, rows) {
    if (!origin) return;
    const { template, element } = origin;
    const lines = rows(listed + 1);
    if (lines.length > listed) return;
    // Plusieurs lignes forment une liste : ce qui se lit pour la première se prévoit pour les autres.
    if (lines.length > 1) for (let index = 0; index < lines.length; index++) this.#columns(lines[index], `#${template.id}[]`, `${template.id}/${element}/${index}`);
    else if (lines.length) this.#columns(lines[0], `#${template.id}`, element);
  }
  #columns(row, origin, element) {
    for (const [column, value] of Object.entries(row)) {
      const path = `${origin}>${column}`;
      if (typeof value === 'number') { if (counter.test(column)) this.#fact(path, element, value); }
      else if (typeof value !== 'string') continue;
      else if (token.test(value)) this.#fact(path, element, value);
      else if ('{['.includes(value[0]) && value.length < 20_000) {
        let inner;
        try { inner = JSON.parse(value); } catch { continue; }
        this.#identifiers(inner, path, element, 0);
      }
    }
  }
  /** Dans un objet enregistré, seuls comptent les identifiants qu’il cite : le sien, celui de sa zone, ceux de ses notes. */
  #identifiers(value, path, element, depth) {
    if (value === null || typeof value !== 'object' || depth > 3) return;
    if (Array.isArray(value)) { value.slice(0, listed).forEach((item, index) => this.#identifiers(item, `${path}[]`, `${path}/${element}/${index}`, depth + 1)); return; }
    for (const [name, item] of Object.entries(value)) {
      const place = `${path}.${name}`;
      if (/^id$|Id$/u.test(name) && typeof item === 'string' && token.test(item)) this.#fact(place, element, item);
      else if (/Ids$/u.test(name) && Array.isArray(item)) item.slice(0, listed).forEach((one, index) => { if (typeof one === 'string' && token.test(one)) this.#fact(`${place}[]`, `${place}/${element}/${index}`, one); });
      else if (item && typeof item === 'object') this.#identifiers(item, place, element, depth + 1);
    }
  }
  /** Une lecture prévue a servi. */
  served({ template }) { const count = this.#counts.get(template) ?? { asked: 0, used: 0 }; count.used++; this.#counts.set(template, count); }

  /** Les lectures dont toutes les valeurs sont connues et qui n’ont pas encore été faites. */
  next() {
    const steps = [];
    for (const template of this.#plan.templates.values()) {
      if (template.constant && template.seen < 2) continue;
      const lists = template.slots.map(slot => slot.path === undefined ? undefined : this.#facts.get(slot.path));
      if (template.slots.some((slot, index) => slot.path !== undefined && !lists[index])) continue;
      const elements = template.each ? lists[template.slots.findIndex(slot => slot.each)].keys() : [whole];
      for (const element of elements) {
        if (!this.#opened && ofList(element)) continue;
        const mark = `${template.id} ${element}`;
        if (this.#asked.has(mark)) continue;
        const args = template.slots.map((slot, index) => {
          if (slot.path === undefined) return slot.value;
          const value = lists[index].get(slot.each ? element : whole);
          return value === undefined || !slot.prefix ? value : slot.prefix + value;
        });
        if (args.includes(undefined)) continue;
        this.#asked.add(mark);
        const count = this.#counts.get(template) ?? { asked: 0, used: 0 };
        count.asked++;
        this.#counts.set(template, count);
        steps.push({ sql: template.sql, args, origin: { template, element } });
      }
    }
    return steps;
  }
  /** Fin de l’appel : ce qui ne sert plus quitte le plan. */
  end() {
    for (const [template, { asked, used }] of this.#counts) {
      if (used * 8 >= asked) template.idle = 0;
      else if (++template.idle >= patience) {
        this.#plan.templates.delete(template.key);
        for (const other of this.#plan.templates.values()) other.followers.delete(template);
      }
    }
  }
}

/** Les méthodes d’un stockage, chacune annoncée à la base ; une base qui n’a rien à prévoir reçoit l’objet tel quel. */
export function announced(api, foresee, name = '') {
  const plain = value => value !== null && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype;
  const result = Object.create(Object.getPrototypeOf(api), Object.getOwnPropertyDescriptors(api));
  for (const [key, descriptor] of Object.entries(Object.getOwnPropertyDescriptors(api))) {
    const { value } = descriptor;
    if (typeof value === 'function' && !/^class\b/u.test(Function.prototype.toString.call(value))) {
      const original = value;
      Object.defineProperty(result, key, { ...descriptor, value(...args) { return foresee(`${name}${key}`, args, () => original.apply(this === result ? api : this, args)); } });
    } else if (plain(value) && !Object.isFrozen(value)) Object.defineProperty(result, key, { ...descriptor, value: announced(value, foresee, `${name}${key}.`) });
  }
  return result;
}
