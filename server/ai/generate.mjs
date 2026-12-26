import { invalid } from '../validation.mjs';
import { phrase } from '../phrase.mjs';
import { parseTableText, serializeTableText } from '../table-text.mjs';
import { firstJson, plainLine } from './text.mjs';
import { asked, choice, sameLanguageAs, UnusableAnswer, wrapped } from './prompts.mjs';

// Ce que l’IA crée à partir d’une demande écrite. La réponse est bornée ici : la page ne dessine que ce qui en sort.

export const generatedLimits = { ideas: 20, nodes: 40, depth: 5, shapes: 40, links: 60, columns: 8, rows: 20, branches: 8 };
const list = value => Array.isArray(value) ? value : [];
const misshapen = key => new UnusableAnswer(`Ta réponse n’était pas l’objet JSON demandé, avec la clé "${key}".`);
const object = properties => ({ type: 'object', additionalProperties: false, required: Object.keys(properties), properties });
const array = items => ({ type: 'array', items });
const text = { type: 'string' };
const whole = { type: 'integer' };

/** Chaque texte une fois, dans l’ordre rendu. */
function lines(values, limit, most, known = []) {
  const seen = new Set(known.map(value => value.toLocaleLowerCase('fr')));
  return list(values).filter(value => typeof value === 'string').map(value => plainLine(value, limit)).filter(value => {
    const key = value.toLocaleLowerCase('fr');
    return value && !seen.has(key) && seen.add(key);
  }).slice(0, most);
}

/** Les numéros rendus par le modèle deviennent une suite sûre : une racine, chaque parent avant ses enfants, aucune boucle. */
function readTree(entries) {
  const nodes = new Map();
  for (const entry of entries) {
    const n = Number(entry?.n);
    const label = plainLine(typeof entry?.texte === 'string' ? entry.texte : '', 120);
    if (Number.isSafeInteger(n) && label && !nodes.has(n) && nodes.size < generatedLimits.nodes) nodes.set(n, { n, label, parent: Number(entry.parent) });
  }
  if (nodes.size < 2) throw misshapen('noeuds');
  const root = [...nodes.values()].find(({ n, parent }) => parent === n || !nodes.has(parent)) ?? nodes.values().next().value;
  const children = new Map();
  for (const node of nodes.values()) if (node !== root) {
    const parent = nodes.has(node.parent) && node.parent !== node.n ? node.parent : root.n;
    children.set(parent, [...children.get(parent) ?? [], node]);
  }
  const placed = [{ label: root.label, parent: null, depth: 0 }];
  const reached = new Set([root.n]);
  const visit = (n, index) => {
    for (const child of children.get(n) ?? []) {
      if (reached.has(child.n)) continue;
      reached.add(child.n);
      const above = placed[index].depth >= generatedLimits.depth ? placed[index].parent : index;
      placed.push({ label: child.label, parent: above, depth: placed[above].depth + 1 });
      visit(child.n, placed.length - 1);
    }
  };
  visit(root.n, 0);
  // Une boucle à l’écart de la racine s’y rattache.
  for (const node of nodes.values()) if (!reached.has(node.n)) {
    reached.add(node.n);
    placed.push({ label: node.label, parent: 0, depth: 1 });
    visit(node.n, placed.length - 1);
  }
  return placed;
}

const forms = { etape: 'rect', decision: 'diamond', debut: 'ellipse', fin: 'ellipse' };

function readDiagram(answer, org) {
  if (!Array.isArray(answer?.formes)) throw misshapen('formes');
  const nodes = new Map();
  for (const entry of answer.formes) {
    const n = Number(entry?.n);
    const label = plainLine(typeof entry?.texte === 'string' ? entry.texte : '', 120);
    if (Number.isSafeInteger(n) && label && !nodes.has(n) && nodes.size < generatedLimits.shapes) {
      nodes.set(n, { id: `f${n}`, label, shape: org ? 'rounded' : Object.hasOwn(forms, entry.forme) ? forms[entry.forme] : 'rect' });
    }
  }
  if (nodes.size < 2) throw new UnusableAnswer('Il faut au moins deux formes, chacune avec son numéro et son texte.');
  const pairs = new Set();
  const edges = [];
  for (const link of list(answer.liens)) {
    const [from, to] = [Number(link?.de), Number(link?.vers)];
    if (from === to || !nodes.has(from) || !nodes.has(to) || pairs.has(`${from}>${to}`) || edges.length >= generatedLimits.links) continue;
    pairs.add(`${from}>${to}`);
    const label = org ? '' : plainLine(typeof link.texte === 'string' ? link.texte : '', 60);
    edges.push({ from: `f${from}`, to: `f${to}`, ...(label && { label }) });
  }
  if (!edges.length) throw new UnusableAnswer('Il manquait les liens entre les formes, avec leurs numéros "de" et "vers".');
  return { nodes: [...nodes.values()], edges };
}

/** Une cellule qui commence par « = » deviendrait un calcul : elle se poserait autrement qu’elle ne s’est lue. */
const cell = (value, limit) => plainLine(['string', 'number'].includes(typeof value) ? String(value) : '', limit).replace(/^[=\s]+/u, '');

function readGrid(answer) {
  const header = list(answer?.colonnes).slice(0, generatedLimits.columns).map(value => cell(value, 60));
  if (!header.length || !header.some(Boolean)) throw misshapen('colonnes');
  const rows = [header];
  let cut = answer.colonnes.length > header.length;
  for (const values of list(answer.lignes)) {
    const row = header.map((_, index) => cell(list(values)[index], 200));
    if (!row.some(Boolean)) continue;
    if (rows.length > generatedLimits.rows || serializeTableText([...rows, row]).length > 8000) { cut = true; break; }
    rows.push(row);
  }
  if (rows.length < 2) throw misshapen('lignes');
  // Relu comme le tableau le lira.
  return { grid: parseTableText(serializeTableText(rows)), ...(cut && { cut: true }) };
}

const none = () => ({});
const create = definition => ({ minimum: 0, reads: 'nothing', prompted: true, options: none, ...definition });

export const generation = {
  ideas: create({
    options({ count }) {
      if (count !== undefined && (!Number.isInteger(count) || count < 3 || count > generatedLimits.ideas)) throw invalid(phrase('Demandez de 3 à {most} idées.', { most: generatedLimits.ideas }));
      return { count: count ?? 8 };
    },
    schema: () => object({ idees: array(text) }),
    messages: (_, { count }, request) => asked(request, `Propose ${count} idées différentes en réponse à cette demande, une par post-it : chacune se comprend seule, en quinze mots au plus, sans numéro.
Réponds seulement par un objet JSON de cette forme : {"idees":["…","…"]}`),
    read(answer) {
      const ideas = lines(firstJson(answer)?.idees, 200, generatedLimits.ideas);
      if (!ideas.length) throw misshapen('idees');
      return { ideas };
    },
  }),
  mindmap: create({
    schema: () => object({ noeuds: array(object({ n: whole, parent: whole, texte: text })) }),
    messages: (_, __, request) => asked(request, `Fais une carte mentale qui répond à cette demande : un sujet central, trois à six branches, puis deux à quatre détails par branche quand ils sont utiles. Chaque texte tient en un à six mots. Le sujet central porte le numéro 1 et le parent 0 ; chaque autre nœud donne le numéro de son parent.
Réponds seulement par un objet JSON de cette forme : {"noeuds":[{"n":1,"parent":0,"texte":"…"},{"n":2,"parent":1,"texte":"…"}]}`),
    read(answer) {
      const entries = firstJson(answer)?.noeuds;
      if (!Array.isArray(entries)) throw misshapen('noeuds');
      return { tree: readTree(entries) };
    },
  }),
  diagram: create({
    options: ({ kind }) => ({ kind: choice(kind, ['flow', 'org'], 'flow') }),
    schema: (_, { kind }) => object({
      formes: array(object({ n: whole, texte: text, ...(kind === 'flow' && { forme: { type: 'string', enum: Object.keys(forms) } }) })),
      liens: array(object({ de: whole, vers: whole, ...(kind === 'flow' && { texte: text }) })),
    }),
    messages: (_, { kind }, request) => asked(request, kind === 'org'
      ? `Fais un organigramme qui répond à cette demande, du plus haut niveau au plus bas. N’invente aucun nom de personne : écris une fonction ou une équipe. Chaque lien va du responsable vers ce qui dépend de lui.
Réponds seulement par un objet JSON de cette forme : {"formes":[{"n":1,"texte":"…"}],"liens":[{"de":1,"vers":2}]}`
      : `Fais un schéma qui répond à cette demande : ses étapes dans l’ordre, avec leurs décisions. Trois à quinze formes, un texte court dans chacune. "forme" vaut "debut", "etape", "decision" ou "fin". Le texte d’un lien reste vide, sauf après une décision.
Réponds seulement par un objet JSON de cette forme : {"formes":[{"n":1,"texte":"…","forme":"debut"}],"liens":[{"de":1,"vers":2,"texte":""}]}`),
    read: (answer, _, { kind }) => ({ diagram: readDiagram(firstJson(answer), kind === 'org') }),
  }),
  grid: create({
    schema: () => object({ colonnes: array(text), lignes: array(array(text)) }),
    messages: (_, __, request) => asked(request, `Fais un tableau qui répond à cette demande : deux à six colonnes, trois à douze lignes, quelques mots par cellule. Laisse vide une cellule dont tu ne connais pas le contenu.
Réponds seulement par un objet JSON de cette forme : {"colonnes":["…","…"],"lignes":[["…","…"]]}`),
    read: answer => readGrid(firstJson(answer)),
  }),
  /** Le premier objet est le nœud à prolonger ; les autres, son chemin depuis la racine et ses enfants actuels, disent quoi ne pas répéter. */
  branch: {
    minimum: 1, first: true, accepts: type => type === 'rect', options: none,
    schema: () => object({ branches: array(text) }),
    messages: (contents, _, { items }) => {
      const known = items.flatMap(({ parent }, index) => parent === items[0].id ? [index + 1] : []);
      return wrapped(contents, `Ces contenus sont les nœuds d’une carte mentale. Prolonge le nœud 1 : propose trois à cinq sous-nœuds nouveaux, d’un à six mots chacun.${known.length ? ` Ses sous-nœuds actuels portent les numéros ${known.join(', ')} : ne les répète pas.` : ''}
Réponds seulement par un objet JSON de cette forme : {"branches":["…","…"]}`, sameLanguageAs.contents, 'create');
    },
    read(answer, items) {
      const branches = lines(firstJson(answer)?.branches, 120, generatedLimits.branches, items.map(item => item.text));
      if (!branches.length) throw misshapen('branches');
      return { branches };
    },
  },
};
