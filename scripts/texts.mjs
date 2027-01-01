#!/usr/bin/env node
/**
 * Textes de l’interface et de ses traductions. Mode d’emploi : docs/engineering/langues.md.
 *   check                       contrôle joué par la CI
 *   list <fichier[:l1-l2]>…     textes encore écrits en dur
 *   wrap <fichier[:l1-l2]>…     enrobe ceux qui se lisent sans ambiguïté, liste les autres
 *   missing [langue]            numérote les phrases sans traduction, dans .local/textes-<langue>.json
 *   add <langue> <catalogue>    lit « numéro<tabulation>traduction » (pluriel : formes séparées par « | »)
 *   record                      abaisse la liste des fichiers pas encore traduits
 */
import { execFileSync } from 'node:child_process';
import { existsSync, globSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseSync } from 'vite';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const catalogueFolder = 'src/i18n';
export const pendingFile = `${catalogueFolder}/pending.json`;
/**
 * Rang des règles qui cherchent les textes en dur. L’augmenter quand elles en voient davantage : la liste d’attente repart
 * alors de ce qu’elles trouvent, une seule fois, et ne se compare plus qu’aux listes du même rang.
 */
const searchRules = 2;
const listed = ({ rules, ...files }) => ({ rules, files });

const callers = new Set(['t', 'tc', 'plural', 'rich', 'phrase', 'phrasePlural']);
const shownAttributes = /^(aria-(label|description|roledescription|valuetext|placeholder)|title|placeholder|alt|label|hint|text|heading|description|caption|summary|legend|empty|action|message|note|help|tooltip|singular|plural)$/u;
const technicalAttributes = /^(className|class|id|key|name|type|role|href|src|rel|target|method|style|d|viewBox|fill|stroke|transform|points|autoComplete|inputMode|enterKeyHint|pattern|accept|value|htmlFor|form|data-.*|aria-(live|current|haspopup|controls|labelledby|describedby|keyshortcuts|orientation|sort|autocomplete|activedescendant|owns))$/u;
const technicalCalls = /^(querySelector|querySelectorAll|closest|matches|getAttribute|setAttribute|removeAttribute|hasAttribute|addEventListener|removeEventListener|getElementById|createElement|createElementNS|getItem|setItem|removeItem|import|fetch|startsWith|endsWith|includes|indexOf|split|exec|test|has|delete|prepare|run|contains|toggle|set|append|get|getPropertyValue|setProperty|requestPermission|registerProperty|supports|require|glob|actionGroup)$/u;
// Noms propres, formats et touches de l’API du navigateur : les mêmes dans toutes les langues.
/** Dans ces fichiers, un mot anglais seul nomme une balise ou une cellule du dessin Visio ou Draw.io, pas un texte affiché. */
const drawingFiles = /^src\/(visio-scene|board-visio-export|drawio-xml)\.ts$/u;
const sameEverywhere = /^(Aa|Canevif|Canevif|Mural|Miro|FigJam|Klaxoon|GitHub|OpenAI|OpenShift|Draw\.io|PostgreSQL|SQLite|LiveKit|Mermaid|Graphviz|Excel|Word|PowerPoint|Visio|Google|Microsoft|Unsplash|Mac|Windows|Escape|Enter|Tab|Space|Spacebar|Backspace|Delete|Insert|Home|End|Page(Up|Down)|Arrow(Up|Down|Left|Right)|Shift(Left|Right)?|Control(Left|Right)?|Alt(Left|Right)?|Meta(Left|Right)?|Key[A-Z]|Digit\d|Numpad\w*|Esc|Del|Bearer|Authorization|Inter|Arial|Georgia|Courier New|Noto Sans|Helvetica|Roboto|Segoe UI|Times New Roman|Verdana|Accept|Origin|Content-Type|AbortError|TimeoutError|[A-Z][A-Za-z]*Error|NotAllowed\w*|Ctrl|Alt|Option|Mod|[A-Z0-9 .,/+×-]+|px|ms|vs|auto|(https?:|mailto:|\/).*)$/u;

const letters = /\p{L}{2}/u;
export const accented = /[\u00c0-\u00d6\u00d8-\u00f6\u00f8-\u017f’«»…]/u;

// Mots qu’aucun nom technique ne contient, séparés par des espaces : « Tableaux actifs », « {name} sur {limit} ».
export const frenchWords = /(?<![\p{L}\d_:/.#-])(le|la|les|un|une|des|du|de|et|ou|par|pour|sur|sous|dans|avec|sans|est|sont|pas|puis|vers|chez|entre|depuis|encore|ici|ce|cet|cette|ces|votre|vos|notre|nos|leur|leurs|aucun|aucune|chaque|tous|tout|toute|toutes|au|aux|qui|que|il|elle|ne|se|voix|vide|nouveau|nouvelle|ajouter|annuler|choisir|cliquer|copier|effacer|enregistrer|exporter|fermer|importer|modifier|ouvrir|remplacer|retirer|supprimer|tableaux?|objets?|membres?|personnes?|lignes?|colonnes?|cartes?|salons?|espaces?|verrou|remplace|suspendus?|actifs?|indisponibles?|absente?s?|illisibles?|impossibles?)(?![\p{L}\d_:/=(-])/iu;
/** Du français sans accent. Les listes de mots cherchés, le CSS, le XML et les expressions régulières n’en sont pas. */
const plainFrench = value => /\s/u.test(value) && !/[|\n<>;$\\[\]]|sans-serif/u.test(value) && frenchWords.test(value);
/** « <text x="3">Bloc de code</text> », « name="Objet 3" » : une phrase posée dans le SVG, le XML ou l’HTML qu’un fichier écrit. */
const french = value => plainFrench(value)
  || [...value.matchAll(/(?:>|(?:title|name|alt|aria-label|descr)=")(\p{L}[^<>"=;]*)(?=[<"])/gu)].some(([, inside]) => plainFrench(`${inside} `));

/** Une phrase, et non un nom technique. */
function reads(text) {
  const value = text.replace(/\{\w*\}/gu, ' ').replace(/ +/gu, ' ').trim();
  if (value === 'à' || value === 'IA' || french(text.replace(/\{\w*\}/gu, ' '))) return true;
  if (!letters.test(value) || sameEverywhere.test(value)) return false;
  // « {count} objets restent », « {count} post-it » : un nombre ou un nom suivi de mots.
  if (/^\{\w*\} \p{Ll}{2,}[\p{Ll}' -]*[.:]?$/u.test(text.trim())) return true;
  if (/(\d|\})px /u.test(text)) return false;
  if (/^\d+ \p{Ll}{2,}/u.test(value)) return true;
  return accented.test(value) || /^\p{Lu}\p{Ll}+-\p{Ll}/u.test(value) || /^\p{Lu}\p{Ll}+(?=$|[ \u00a0\u202f,.;:!?'])/u.test(value) || /^[\p{Ll}'-]{1,}( [\p{Ll}'-]+){2,}[ .,:;!?]*$/u.test(value)
    || /^[\p{Ll}'-]{2,} [\p{Ll}'-]{2,}$/u.test(value) && !/-/u.test(value) || /^(de|du|des|par|pour|sur|dans|avec|le|la|les) \{/u.test(text.trim());
}
/** Le nom d’un composant se lit à l’écran ; celui d’un champ, d’une image ou d’une balise non. */
const componentText = (name, element, text) => (/^data-(tooltip|label)$/u.test(name) || name === 'name' && /^\p{Lu}/u.test(element?.name?.name ?? '')) && /^\p{Lu}/u.test(text) && letters.test(text);
/** `count(total, 'objet')` : une fonction du fichier qui accorde un nom. */
const counters = /^(count|counted|counts|quantity|quantities)$/u;
const units = /^[^\p{L}]*(px|ms|cm|mm|ko|Mo)?[^\p{L}]*$/u;
const shows = text => text.trim() === 'IA' || letters.test(text.replace(/\{\w*\}/gu, ' ')) && !units.test(text) && !sameEverywhere.test(text.trim());

/** Ce que JSX garde d’un texte écrit sur plusieurs lignes. */
const entities = { nbsp: '\u00a0', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", laquo: '«', raquo: '»', hellip: '…', middot: '·', rsquo: '’' };
const decoded = text => text.replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/giu, (entity, decimal, hexadecimal, name) =>
  decimal ? String.fromCodePoint(Number(decimal)) : hexadecimal ? String.fromCodePoint(Number.parseInt(hexadecimal, 16)) : entities[name] ?? entity);
function jsxText(raw) {
  const value = decoded(raw);
  const lines = value.split(/\r\n|\n|\r/u);
  if (lines.length === 1) return value;
  return lines.map((line, index) => {
    let text = line.replace(/\t/gu, ' ');
    if (index > 0) text = text.replace(/^ +/u, '');
    if (index < lines.length - 1) text = text.replace(/ +$/u, '');
    return text;
  }).filter(Boolean).join(' ');
}

const calleeName = node => node.callee?.type === 'Identifier' ? node.callee.name
  : node.callee?.type === 'MemberExpression' && !node.callee.computed ? node.callee.property.name
    : node.callee?.type === 'V8IntrinsicExpression' ? '' : '';

/** Fonctions de `server/` qui reçoivent un refus, ou le nom d’un champ placé dans une phrase : son rang parmi leurs arguments. */
const messageRanks = { invalid: 0, spokenError: 0, spoken: 0, say: 0, named: 0, nameText: 1, requiredText: 1, calendarDateInput: 1, RequestError: 2, plainText: 2 };
const messageRank = name => Object.hasOwn(messageRanks, name ?? '') ? messageRanks[name] : -1;

/** Textes d’un fichier : `hard` sont écrits en dur, `calls` passent par les traductions, `faults` sont mal employés. */
export function readTexts(path, source) {
  const program = parseSync(path, source, { sourceType: 'module', lang: path.endsWith('.tsx') ? 'tsx' : path.endsWith('.ts') || path.endsWith('.mts') ? 'ts' : 'js' });
  if (program.errors.length) throw new Error(`${path} : ${program.errors[0].message}`);
  const server = path.startsWith('server/');
  const starts = [0];
  for (let index = source.indexOf('\n'); index >= 0; index = source.indexOf('\n', index + 1)) starts.push(index + 1);
  const lineAt = offset => { let low = 0; let high = starts.length - 1; while (low < high) { const middle = (low + high + 1) >> 1; if (starts[middle] <= offset) low = middle; else high = middle - 1; } return low + 1; };
  // « hors traduction : raison » excuse la ligne qui le porte et la suivante.
  const excused = new Set(program.comments.filter(({ value }) => /hors traduction\s*:\s*\S/u.test(value))
    .flatMap(({ end }) => [lineAt(end), lineAt(end) + 1]));
  // Une fonction d’un autre module qui porte le même nom n’est pas une traduction : ce qu’elle écrit attend encore.
  const foreign = new Set();
  for (const node of program.program.body) {
    const declared = node.type === 'ExportNamedDeclaration' ? node.declaration : node;
    if (node.type === 'ImportDeclaration' && !/(i18n\/(text|rich)|phrase)(\.\w+)?$/u.test(node.source.value.replace(/^\.\/(?=(text|rich)\.)/u, path.startsWith(`${catalogueFolder}/`) ? 'i18n/' : './'))) for (const { local } of node.specifiers) foreign.add(local.name);
    else if (declared?.type === 'FunctionDeclaration') foreign.add(declared.id.name);
    else if (declared?.type === 'VariableDeclaration') for (const { id } of declared.declarations) if (id.type === 'Identifier') foreign.add(id.name);
  }
  const hard = [];
  const calls = [];
  const faults = [];
  const literal = node => node?.type === 'Literal' && typeof node.value === 'string' ? node.value
    : node?.type === 'TemplateLiteral' && node.expressions.length === 0 ? node.quasis[0].value.cooked : undefined;
  const report = (node, text, kind) => { const line = lineAt(node.start); if (!excused.has(line) && !(drawingFiles.test(path) && /^[A-Z][A-Za-z.]*$/u.test(text))) hard.push({ line, start: node.start, end: node.end, text, kind, node }); };

  function readCall(node, name) {
    const line = lineAt(node.start);
    const at = ['plural', 'phrasePlural'].includes(name) ? [1, 2] : name === 'tc' ? [0, 1] : [0];
    const given = at.map(index => literal(node.arguments[index]));
    if (given.some(text => text === undefined)) { faults.push({ line, text: `${name}(…) attend une phrase écrite sur place` }); return; }
    calls.push(at.length === 1 ? { line, key: key(given[0]), forms: [given[0]] }
      : name === 'tc' ? { line, key: `${key(given[1])} ⟦${given[0]}⟧`, forms: [given[1]] }
        : { line, key: `${key(given[0])} | ${key(given[1])}`, forms: given, plural: true });
  }

  /** Message que la page montre : une phrase fixe sert de clé telle quelle, une phrase à trous passe par `phrase`. */
  function readMessage(node) {
    if (!node) return;
    if (node.type === 'ConditionalExpression') { readMessage(node.consequent); readMessage(node.alternate); return; }
    if (node.type === 'LogicalExpression') { readMessage(node.left); readMessage(node.right); return; }
    const text = literal(node);
    if (text !== undefined) { if (shows(text)) calls.push({ line: lineAt(node.start), key: key(text), forms: [text], message: true }); }
    else if (node.type === 'TemplateLiteral') report(node, templateText(node), 'template');
  }

  /** Fonctions du fichier qui ne font que porter un message, ou le nom d’un champ, jusqu’à la réponse : leurs rangs. */
  const carriers = new Map();
  if (server) for (const node of walk(program.program)) {
    const [name, maker] = node.type === 'VariableDeclarator' ? [node.id.name, node.init] : node.type === 'FunctionDeclaration' ? [node.id?.name, node] : [];
    if (!name || !/Function/u.test(maker?.type)) continue;
    const ranks = new Set();
    for (const made of walk(maker.body)) {
      const given = made.type === 'NewExpression' || made.type === 'CallExpression' ? made.arguments[messageRank(calleeName(made))] : undefined;
      const rank = given?.type === 'Identifier' ? maker.params.findIndex(param => (param.left ?? param).name === given.name) : -1;
      if (rank < 0) continue;
      ranks.add(rank);
      readMessage(maker.params[rank].right);
    }
    if (ranks.size) carriers.set(name, ranks);
  }
  /** `reason` porte tantôt une phrase, tantôt un code : seule la phrase a une espace. */
  const readReason = node => {
    for (const part of node?.type === 'ConditionalExpression' ? [node.consequent, node.alternate] : [node]) {
      if (part?.type === 'ConditionalExpression') readReason(part);
      else if (/\s/u.test(literal(part) ?? '') || part?.type === 'TemplateLiteral' && part.expressions.length && reads(templateText(part))) readMessage(part);
    }
  };

  function visit(node, parent, slot, context) {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) { for (const item of node) visit(item, parent, slot, context); return; }
    if (typeof node.type !== 'string') return;
    if (/^(TS(TypeAnnotation|TypeAliasDeclaration|InterfaceDeclaration|TypeParameter\w*|LiteralType|AsConst))$/u.test(node.type)
      || /^(Import|ExportAll)Declaration$/u.test(node.type) || node.type === 'RegExpLiteral') return;
    if (server) {
      if (node.type === 'CallExpression' || node.type === 'NewExpression') {
        const name = calleeName(node);
        if (callers.has(name) && name.startsWith('phrase') && !foreign.has(name)) { readCall(node, name); visit(node.arguments.slice(1), node, 'arguments', context); return; }
        if (carriers.has(name) && node.callee.type === 'Identifier') for (const rank of carriers.get(name)) readMessage(node.arguments[rank]);
        else readMessage(node.arguments[messageRank(name)]);
      } else if (node.type === 'Property' && !node.computed && (node.key.name ?? node.key.value) === 'message' && parent?.type === 'ObjectExpression') readMessage(node.value);
      else if (node.type === 'Property' && !node.computed && (node.key.name ?? node.key.value) === 'reason' && parent?.type === 'ObjectExpression') readReason(node.value);
      else if (node.type === 'VariableDeclarator' && node.id.name === 'reason') readReason(node.init);
    } else {
      if (node.type === 'CallExpression' && node.callee.type === 'Identifier' && node.callee.name === 'plural' && foreign.has('plural')) {
        report(node, `plural(… ${node.arguments.map(literal).filter(Boolean).join(' | ')})`, 'plural');
        return;
      }
      if (node.type === 'CallExpression' && node.callee.type === 'Identifier' && callers.has(node.callee.name) && !foreign.has(node.callee.name)) {
        readCall(node, node.callee.name);
        visit(node.arguments.slice({ plural: 3, tc: 2 }[node.callee.name] ?? 1), node, 'arguments', context);
        return;
      }
      // Dates, nombres et tris suivent la langue de la page : `locale`, de src/i18n/text.ts.
      if ((node.type === 'CallExpression' || node.type === 'NewExpression') && (/^(localeCompare|toLocale\w+)$/u.test(calleeName(node)) || node.callee.object?.name === 'Intl')) {
        for (const argument of node.arguments) if (/^fr(-FR)?$/u.test(literal(argument) ?? '')) report(argument, argument.value, 'locale');
      }
      if (node.type === 'CallExpression' && node.callee.type === 'Identifier' && counters.test(node.callee.name) && node.arguments.length > 1) {
        for (const argument of node.arguments.slice(1)) if (shows(literal(argument) ?? '')) report(argument, literal(argument), 'string');
        visit(node.arguments.filter(argument => literal(argument) === undefined), node, 'arguments', undefined);
        return;
      }
      if (node.type === 'JSXText') {
        const text = jsxText(node.value);
        if (shows(text)) report(node, text, 'jsx');
        return;
      }
      if (node.type === 'JSXAttribute') {
        const name = node.name.type === 'JSXNamespacedName' ? '' : node.name.name;
        if (node.value?.type === 'Literal' && technicalAttributes.test(name) && componentText(name, parent, node.value.value)) { report(node.value, node.value.value, 'attribute'); return; }
        if (technicalAttributes.test(name)) { if (node.value?.type === 'JSXExpressionContainer' && !/^(className|style|key|d|points|viewBox)$/u.test(name)) visit(node.value.expression, node, 'technical', { technical: true }); return; }
        if (node.value?.type === 'Literal') { if (shownAttributes.test(name) ? shows(node.value.value) : reads(node.value.value)) report(node.value, node.value.value, 'attribute'); return; }
        visit(node.value, node, 'value', { shown: shownAttributes.test(name) });
        return;
      }
      // Un mot seul écrit entre deux balises se voit, même en minuscules : « (vous) », « autre onglet ».
      if (node.type === 'JSXExpressionContainer' && /^JSX(Element|Fragment)$/u.test(parent?.type)) { visit(node.expression, node, 'expression', { shown: true }); return; }
      if (node.type === 'Literal' && typeof node.value === 'string') {
        if (context?.shown ? shows(node.value) : reads(node.value)) report(node, node.value, 'string');
        return;
      }
      // « membre » ou « membres », « permis » ou « fermés » : deux mots entre lesquels une phrase choisit.
      if (node.type === 'ConditionalExpression' && !context?.shown && !context?.technical) {
        const [one, other] = [node.consequent, node.alternate].map(literal);
        if (one && other && (reads(one) || reads(other) || [one, other].some(word => [`${word}s`, `${word}x`].some(many => many === one || many === other)))) context = { shown: true };
      }
      if (node.type === 'TemplateLiteral') {
        const text = templateText(node);
        if (context?.shown ? shows(text) : reads(text)) report(node, text, 'template');
        // « {count} {suspendu ou suspendus} » : les mots choisis dans une phrase en font partie.
        const sentence = context?.shown ? shows(text) : reads(text);
        for (const expression of node.expressions) visit(expression, node, 'expressions', sentence ? { shown: true } : undefined);
        return;
      }
      if (node.type === 'TaggedTemplateExpression') { visit(node.quasi.expressions, node, 'expressions', undefined); return; }
      if (node.type === 'BinaryExpression' && node.operator !== '+') {
        for (const side of [node.left, node.right]) if (literal(side) === undefined) visit(side, node, 'side', undefined);
        return;
      }
      // Un identifiant fermé : son texte affiché s’écrit ailleurs.
      if (node.type === 'TSAsExpression' && literal(node.expression) !== undefined && node.typeAnnotation.typeName?.name === 'const') return;
      if (node.type === 'SwitchCase') { visit(node.consequent, node, 'consequent', undefined); return; }
      if (node.type === 'MemberExpression' && node.computed && literal(node.property) !== undefined) { visit(node.object, node, 'object', undefined); return; }
      if ((node.type === 'CallExpression' || node.type === 'NewExpression') && (technicalCalls.test(calleeName(node)) || /^(Set|Map|RegExp|URL|URLSearchParams)$/u.test(calleeName(node)))) {
        visit(node.callee, node, 'callee', undefined);
        for (const argument of node.arguments) if (literal(argument) === undefined && !(argument.type === 'ConditionalExpression' && calleeName(node) === 'actionGroup')) visit(argument, node, 'arguments', undefined);
        return;
      }
      if (/^(Property|PropertyDefinition|MethodDefinition)$/u.test(node.type)) {
        if (node.computed) visit(node.key, node, 'key', undefined);
        const name = String(node.key.name ?? node.key.value ?? '');
        visit(node.value, node, 'value', { shown: shownAttributes.test(name) && !/^(text|action|note|message|description|summary)$/u.test(name) });
        return;
      }
    }
    const inherited = /^(ConditionalExpression|LogicalExpression|JSXExpressionContainer|TSAsExpression|TSNonNullExpression|ParenthesizedExpression)$/u.test(node.type) ? context : undefined;
    for (const slotName of Object.keys(node)) {
      if (slotName === 'type' || slotName === 'typeAnnotation' || slotName === 'typeParameters' || slotName === 'typeArguments' || slotName === 'returnType') continue;
      if (inherited && slotName === 'test') visit(node.test, node, slotName, undefined);
      else visit(node[slotName], node, slotName, inherited);
    }
  }
  visit(program.program, null, '', undefined);
  hard.sort((a, b) => a.start - b.start);
  return { hard, calls, faults, program: program.program };
}

function* walk(node) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) { for (const item of node) yield* walk(item); return; }
  if (typeof node.type !== 'string') return;
  yield node;
  for (const [name, value] of Object.entries(node)) if (name !== 'type' && typeof value === 'object') yield* walk(value);
}

const templateText = node => node.quasis.map((quasi, index) => quasi.value.cooked + (index < node.expressions.length ? `{${holeName(node.expressions[index]) ?? ''}}` : '')).join('');
function holeName(node) {
  if (node.type === 'Identifier') return node.name;
  if (node.type === 'TSNonNullExpression') return holeName(node.expression);
  if (node.type === 'MemberExpression') {
    if (node.computed) return node.object.type === 'Identifier' ? node.object.name : undefined;
    // « {length} objets » ne dit rien à qui traduit : `count`.
    return node.property.name === 'length' || node.property.name === 'size' ? 'count' : node.property.name;
  }
  if (node.type === 'BinaryExpression' && node.operator === '+' && node.right.type === 'Literal' && typeof node.right.value === 'number') return 'number';
  if (node.type === 'CallExpression' && node.arguments.every(argument => argument.type !== 'Literal' || typeof argument.value !== 'string' || /^fr(-FR)?$/u.test(argument.value))) {
    if (node.callee.type === 'Identifier') return /^(t|tc|plural|rich|String|Number|count)$/u.test(node.callee.name) ? undefined : node.callee.name;
    if (node.callee.type === 'MemberExpression' && !node.callee.computed) {
      if (node.callee.property.name === 'format' && node.arguments[0]) return holeName(node.arguments[0]) ?? 'value';
      if (/^toLocale\w+$/u.test(node.callee.property.name)) return holeName(node.callee.object) ?? 'value';
    }
  }
  return undefined;
}
export const key = text => text.normalize('NFC').replace(/[\u00a0\u202f]/gu, ' ');
export const holes = text => [...new Set([...text.matchAll(/\{(\w+)\}|<(\w+)>/gu)].map(([, hole, tag]) => hole ?? `<${tag}>`))].sort().join(' ');

const read = path => readFileSync(join(root, path), 'utf8');
const json = path => JSON.parse(read(path));
const sorted = object => Object.fromEntries(Object.entries(object).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0));
const save = (path, value) => writeFileSync(join(root, path), `${JSON.stringify(value, null, 2)}\n`);

export const sourceFiles = () => globSync(['src/**/*.{ts,tsx}', 'server/**/*.mjs'], { cwd: root })
  .map(path => path.replaceAll('\\', '/')).filter(path => !/\.d\.ts$|^src\/i18n\/(text\.ts|rich\.tsx)$/u.test(path)).sort();

export const languages = () => readdirSync(join(root, catalogueFolder), { withFileTypes: true }).filter(entry => entry.isDirectory()).map(entry => entry.name).sort();
export function readCatalogues(language) {
  return readdirSync(join(root, catalogueFolder, language)).filter(name => name.endsWith('.json') && name !== 'language.json').sort()
    .map(name => ({ name, texts: json(`${catalogueFolder}/${language}/${name}`) }));
}

/** Défauts d’une langue. Seule l’anglaise doit tout avoir ; une autre peut arriver par morceaux tant qu’elle n’est pas dite complète. */
export function languageFaults(language, catalogues, calls, { required }) {
  const faults = [];
  const known = new Map();
  for (const { name, texts } of catalogues) for (const [text, translation] of Object.entries(texts)) {
    if (known.has(text) && JSON.stringify(known.get(text)) !== JSON.stringify(translation)) faults.push(`${language}/${name} : « ${text} » a une autre traduction dans un autre catalogue`);
    known.set(text, translation);
  }
  const rules = new Intl.PluralRules(language).resolvedOptions().pluralCategories;
  const used = new Map(calls.map(call => [call.key, call]));
  for (const [text, call] of used) {
    const translation = known.get(text);
    if (translation === undefined) { if (required) faults.push(`${language} : traduction manquante, ${call.path}:${call.line} « ${text} »`); continue; }
    if (call.plural !== (typeof translation === 'object' || undefined)) { faults.push(`${language} : « ${text} » ${call.plural ? 'attend ses formes de pluriel' : 'attend une seule phrase'}`); continue; }
    if (!call.plural) {
      if (!translation.trim()) faults.push(`${language} : « ${text} » a une traduction vide`);
      if (holes(translation) !== holes(text)) faults.push(`${language} : « ${text} » n’a pas les mêmes trous que « ${translation} »`);
      continue;
    }
    const expected = holes(call.forms.join(' '));
    for (const form of rules) if (translation[form] === undefined && form !== 'many') faults.push(`${language} : « ${text} » n’a pas la forme « ${form} »`);
    for (const [form, value] of Object.entries(translation)) {
      if (!rules.includes(form)) faults.push(`${language} : « ${text} » a une forme inconnue, « ${form} »`);
      // « Un membre » peut taire son nombre, comme en français ; aucune forme n’invente un trou.
      const allowed = new Set(expected.split(' '));
      if (holes(value).split(' ').some(hole => hole && !allowed.has(hole))) faults.push(`${language} : « ${text} » a un trou inconnu dans « ${value} »`);
      if (form === 'other' && holes(value) !== holes(call.forms[1])) faults.push(`${language} : « ${text} » n’a pas les mêmes trous que « ${value} »`);
    }
  }
  for (const text of known.keys()) if (!used.has(text)) faults.push(`${language} : « ${text} » ne sert plus, à retirer`);
  return faults;
}

/** La liste des fichiers pas encore traduits ne peut que rétrécir : ni un nombre, ni la liste, ni le total ne remontent. */
export function pendingFaults(pending, history) {
  const faults = [];
  const total = list => Object.values(list).reduce((sum, count) => sum + count, 0);
  const lowest = new Map();
  for (const list of history) for (const [path, count] of Object.entries(list)) lowest.set(path, Math.min(count, lowest.get(path) ?? Infinity));
  for (const [path, count] of Object.entries(pending)) if (count > (lowest.get(path) ?? Infinity)) faults.push(`${path} : ${count} textes en dur dans la liste, contre ${lowest.get(path)} auparavant`);
  if (history.length) {
    // Un fichier renommé garde sa place : seuls le nombre de fichiers et le total comptent alors.
    if (Object.keys(pending).length > Math.min(...history.map(list => Object.keys(list).length))) faults.push('Un fichier a rejoint la liste des fichiers pas encore traduits');
    if (total(pending) > Math.min(...history.map(total))) faults.push('Le total des textes en dur a augmenté dans la liste');
  }
  return faults;
}

function pendingHistory() {
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'ignore'] });
  if (git('rev-parse', '--is-shallow-repository').trim() === 'true') throw new Error('L’historique Git est incomplet : impossible de vérifier que la liste rétrécit.');
  return git('log', '--full-history', '--format=%H', '--', pendingFile).split('\n').filter(Boolean).flatMap(commit => {
    try {
      const { rules, files } = listed(JSON.parse(git('show', `${commit}:${pendingFile}`)));
      return rules === searchRules ? [files] : [];
    } catch { return []; }
  });
}

export function inspect(files = sourceFiles()) {
  return files.map(path => ({ path, ...readTexts(path, read(path)) }));
}
const hardCount = file => file.hard.length + file.faults.length;

/** Une phrase fixe du serveur sert de clé sans que rien ne la marque : tant que le fichier attend, sa traduction n’est pas exigée. */
function requiredCalls(files, pending) {
  return files.flatMap(({ path, calls }) => calls.filter(call => !(call.message && Object.hasOwn(pending, path))).map(call => ({ ...call, path })));
}
/** Dans un fichier du serveur, un texte attend s’il est à trous sans `phrase`, ou s’il n’a pas de traduction. */
function waiting(file, translated) {
  return hardCount(file) + (file.path.startsWith('server/') ? file.calls.filter(call => call.message && !translated.has(call.key)).length : 0);
}
const translatedKeys = () => new Set(readCatalogues('en').flatMap(({ texts }) => Object.keys(texts)));

function check() {
  const { rules, files: pending } = listed(json(pendingFile));
  const files = inspect();
  const translated = translatedKeys();
  const faults = pendingFaults(pending, pendingHistory());
  if (rules !== searchRules) faults.push(`La liste d’attente date d’un ancien contrôle : \`node scripts/texts.mjs record\` la refait`);
  let lower = 0;
  for (const file of files) {
    const count = waiting(file, translated);
    const allowed = pending[file.path] ?? 0;
    if (count < allowed) lower++;
    if (count <= allowed) continue;
    if (allowed) faults.push(`${file.path} : ${count} textes en dur, ${allowed} admis. Un texte nouveau passe par t(…) ; \`node scripts/texts.mjs list ${file.path}\` les montre`);
    else {
      faults.push(...file.hard.map(({ line, text }) => `${file.path}:${line} texte écrit en dur « ${text.trim().slice(0, 80)} »`), ...file.faults.map(({ line, text }) => `${file.path}:${line} ${text}`));
    }
  }
  const present = new Set(files.map(({ path }) => path));
  for (const path of Object.keys(pending)) if (!present.has(path)) lower++;
  const required = requiredCalls(files, pending);
  // Toutes les phrases comptent pour savoir ce qui sert ; seules les exigées manquent.
  const every = files.flatMap(({ path, calls }) => calls.map(call => ({ ...call, path })));
  for (const language of languages()) {
    const complete = !json(`${catalogueFolder}/${language}/language.json`).unfinished;
    if (complete && Object.keys(pending).length) faults.push(`${language} se dit complète, mais ${Object.keys(pending).length} fichiers attendent encore`);
    const catalogues = readCatalogues(language);
    const must = language === 'en' || complete;
    const missing = new Set(required.map(call => call.key));
    faults.push(...languageFaults(language, catalogues, every, { required: false }));
    if (must) faults.push(...languageFaults(language, catalogues, required, { required: true }).filter(fault => fault.includes('traduction manquante')));
    console.log(`${language} : ${missing.size} phrases exigées, ${catalogues.reduce((sum, { texts }) => sum + Object.keys(texts).length, 0)} traduites`);
  }
  console.log(`Pas encore traduits : ${Object.keys(pending).length} fichiers, ${Object.values(pending).reduce((sum, count) => sum + count, 0)} textes`);
  if (lower) console.log(`${lower} fichiers ont moins de textes en dur que la liste : \`node scripts/texts.mjs record\` les enregistre.`);
  for (const fault of faults) console.error(`✗ ${fault}`);
  if (faults.length) { console.error(`${faults.length} défauts. Mode d’emploi : docs/engineering/langues.md`); process.exitCode = 1; }
}

function record() {
  const known = existsSync(join(root, pendingFile)) ? listed(json(pendingFile)) : undefined;
  const before = known?.rules === searchRules ? known.files : null;
  const translated = translatedKeys();
  const pending = {};
  for (const file of inspect()) {
    const count = waiting(file, translated);
    if (!count) continue;
    // Un fichier absent de la liste n’y entre pas ici, et un nombre n’y monte pas : `check` montrera ce qui dépasse.
    if (before && !Object.hasOwn(before, file.path)) continue;
    pending[file.path] = before ? Math.min(count, before[file.path]) : count;
  }
  save(pendingFile, { rules: searchRules, ...sorted(pending) });
  console.log(`${Object.keys(pending).length} fichiers, ${Object.values(pending).reduce((sum, count) => sum + count, 0)} textes`);
}

const target = argument => {
  const [, path, from, to] = /^(.*?)(?::(\d+)-(\d+))?$/u.exec(argument);
  return { path: relative(root, join(process.cwd(), path)).replaceAll('\\', '/'), from: Number(from ?? 1), to: Number(to ?? Infinity) };
};

const quote = text => `'${text.replaceAll('\\', '\\\\').replaceAll("'", "\\'").replaceAll('\n', '\\n').replaceAll('\u202f', '\\u202f').replaceAll('\u00a0', '\\u00a0')}'`;

/** Noms et valeurs des trous ; rien si un nom manque ou désigne deux valeurs : la phrase s’écrit alors à la main. */
function namedValues(expressions, source) {
  const values = new Map();
  for (const expression of expressions) {
    const name = holeName(expression);
    const code = source.slice(expression.start, expression.end);
    if (!name || values.has(name) && values.get(name) !== code) return undefined;
    values.set(name, code);
  }
  return values;
}
const valuesCode = values => values.size ? `, { ${[...values].map(([name, code]) => name === code ? name : `${name}: ${code}`).join(', ')} }` : '';

function templateCall(node, source) {
  const values = namedValues(node.expressions, source);
  return values && `t(${quote(templateText(node))}${valuesCode(values)})`;
}

/** `count > 1 ? … : …` entre deux phrases. `count === 1` compte zéro au pluriel, le français non : à vérifier, d’où la note rendue. */
function pluralCall(node, source) {
  const { test } = node;
  if (test.type !== 'BinaryExpression' || test.right.type !== 'Literal') return undefined;
  const rule = `${test.operator}${test.right.value}`;
  const sides = { '===1': [node.consequent, node.alternate], '<2': [node.consequent, node.alternate], '<=1': [node.consequent, node.alternate], '>1': [node.alternate, node.consequent], '!==1': [node.alternate, node.consequent] }[rule];
  if (!sides) return undefined;
  const texts = sides.map(side => side.type === 'TemplateLiteral' ? templateText(side) : side.type === 'Literal' && typeof side.value === 'string' ? side.value : undefined);
  if (texts.some(text => !text || !letters.test(text) || !/ /u.test(text)) || !sides.some(side => reads(side.type === 'Literal' ? side.value : templateText(side)))) return undefined;
  const values = namedValues(sides.flatMap(side => side.expressions ?? []), source);
  if (!values) return undefined;
  return { code: `plural(${source.slice(test.left.start, test.left.end)}, ${quote(texts[0])}, ${quote(texts[1])}${valuesCode(values)})`, zero: rule.endsWith('==1') };
}

/** Une phrase JSX entière : textes, valeurs simples et éléments posés dans le texte. */
function sentenceCall(run, source) {
  let phrase = '';
  let element = false;
  const values = new Map();
  const put = (name, code) => {
    let free = name;
    for (let index = 2; values.has(free) && values.get(free) !== code; index++) free = `${name}${index}`;
    values.set(free, code);
    return free;
  };
  for (const child of run) {
    const code = source.slice(child.start, child.end);
    if (child.type === 'JSXText') phrase += jsxText(child.value);
    else if (child.type === 'JSXExpressionContainer') {
      const { expression } = child;
      if (expression.type === 'Literal' && /^\s+$/u.test(expression.value)) phrase += expression.value;
      else phrase += `{${put(holeName(expression), source.slice(expression.start, expression.end))}}`;
    } else {
      element = true;
      const tag = child.openingElement.name.name;
      const texts = child.children.every(item => item.type === 'JSXText') && child.children.length > 0;
      if (texts) {
        const inside = child.children.map(item => jsxText(item.value)).join('');
        const name = put(tag === 'a' || tag === 'button' ? 'link' : tag, `text => ${source.slice(child.start, child.children[0].start)}{text}${source.slice(child.children.at(-1).end, child.end)}`);
        phrase += `<${name}>${inside}</${name}>`;
      } else {
        let inner = child;
        while (inner?.type === 'JSXElement' && inner.children.length === 1) inner = inner.children[0];
        phrase += `{${put((tag === 'time' ? 'date' : inner?.type === 'JSXExpressionContainer' && holeName(inner.expression)) || tag, code)}}`;
      }
    }
  }
  const caller = element ? 'rich' : 't';
  return { phrase, code: `${caller}(${quote(phrase.trim())}${valuesCode(values)})`, element };
}

function wrap(argument) {
  const { path, from, to } = target(argument);
  let source = read(path);
  const { hard, program } = readTexts(path, source);
  const parents = new Map();
  (function link(node, parent) {
    if (Array.isArray(node)) { for (const item of node) link(item, parent); return; }
    if (!node || typeof node !== 'object' || typeof node.type !== 'string') return;
    parents.set(node, parent);
    for (const slot of Object.keys(node)) if (slot !== 'type') link(node[slot], node);
  })(program, null);
  const within = (inner, outer) => inner.start >= outer.start && inner.end <= outer.end;
  const edits = [];
  const left = [];
  const zeros = [];
  const done = new Set();
  const chosen = hard.filter(item => item.line >= from && item.line <= to);
  const flagged = new Set(chosen.map(({ node }) => node));
  for (const item of chosen) {
    if (done.has(item.node)) continue;
    const { node, kind, text } = item;
    const parent = parents.get(node);
    if (kind === 'locale') edits.push({ start: node.start, end: node.end, code: 'locale' });
    else if (kind === 'plural') left.push(item);
    else if (kind !== 'jsx') {
      const choice = parent?.type === 'ConditionalExpression' && parent.test !== node ? pluralCall(parent, source) : undefined;
      if (choice) {
        for (const other of [parent.consequent, parent.alternate]) done.add(other);
        for (const other of chosen) if (within(other.node, parent)) done.add(other.node);
        edits.push({ start: parent.start, end: parent.end, code: choice.code });
        if (choice.zero) zeros.push(`${item.line}: ${choice.code}`);
      } else if (parent?.type === 'BinaryExpression' || parent?.type === 'Property' && parent.key === node) left.push(item);
      else if (kind === 'template') {
        const code = chosen.some(other => other !== item && within(other.node, node)) ? undefined : templateCall(node, source);
        if (code) edits.push({ start: node.start, end: node.end, code }); else left.push(item);
      } else edits.push({ start: node.start, end: node.end, code: kind === 'attribute' ? `{t(${quote(text)})}` : `t(${quote(text)})` });
    } else {
      // Une phrase reste entière : la couper autour d’une valeur ou d’un élément empêcherait de la traduire.
      const siblings = parent.children;
      const plain = child => child.type === 'JSXText' || child.type === 'JSXExpressionContainer' && holeName(child.expression) !== undefined
        || child.type === 'JSXExpressionContainer' && child.expression.type === 'Literal' && /^\s+$/u.test(child.expression.value);
      const inline = child => child?.type === 'JSXElement' && /^(strong|em|b|i|a|code|kbd|time|small|span|button|bdi)$/u.test(child.openingElement.name.name ?? '');
      const nested = child => chosen.some(other => flagged.has(other.node) && within(other.node, child) && other.node.type !== 'JSXText')
        || child.children.some(item2 => item2.type !== 'JSXText') && chosen.some(other => other.node.type === 'JSXText' && within(other.node, child));
      const joins = child => child && (plain(child) || inline(child) && !nested(child));
      let first = siblings.indexOf(node);
      let last = first;
      while (joins(siblings[first - 1])) first--;
      while (joins(siblings[last + 1])) last++;
      // Une icône ou un numéro au bord n’est pas dans la phrase.
      const mute = child => inline(child) && !/\{/u.test(source.slice(child.start, child.end).replace(/=\{[^}]*\}/gu, '')) && !letters.test(child.children.map(item2 => item2.value ?? '').join(''));
      if (mute(siblings[first]) && first < siblings.indexOf(node)) first++;
      if (mute(siblings[last]) && last > siblings.indexOf(node)) last--;
      const isText = child => child.type === 'JSXText' && jsxText(child.value).trim() || child.type === 'JSXExpressionContainer' && child.expression.type !== 'Literal';
      // Un élément au bord, séparé par un saut de ligne, reste hors de la phrase.
      while (inline(siblings[first]) && siblings[first + 1]?.type === 'JSXText' && jsxText(siblings[first + 1].value).trim() === '' && first < last) first += 2;
      while (inline(siblings[last]) && siblings[last - 1]?.type === 'JSXText' && jsxText(siblings[last - 1].value).trim() === '' && last > first) last -= 2;
      const run = siblings.slice(first, last + 1);
      for (const child of run) { done.add(child); for (const other of chosen) if (within(other.node, child)) done.add(other.node); }
      const next = siblings[last + 1];
      const previous = siblings[first - 1];
      const { phrase, code, element } = sentenceCall(run, source);
      const blocks = child => child && (child.type === 'JSXExpressionContainer' && child.expression.type !== 'JSXEmptyExpression' || inline(child));
      const cut = blocks(previous) && /^(\S| \p{Ll})/u.test(phrase) || blocks(next) && /[^ .:!?]\s?$/u.test(phrase);
      if (cut || !run.some(isText)) { left.push(item); continue; }
      // Une espace écrite « {' '} » au bord reste, même suivie d’un retour à la ligne : sinon deux phrases se toucheraient.
      const space = child => child?.type === 'JSXExpressionContainer' && child.expression.type === 'Literal';
      const edge = (child, beside, pattern) => space(child) || space(beside) && !child.value?.trim() ? ' ' : child.type === 'JSXText' ? pattern.exec(child.value)[0] : '';
      const keep = space => space === '' || space.includes('\n') ? space : "{' '}";
      edits.push({ start: run[0].start, end: run.at(-1).end, code: `${keep(edge(run[0], run[1], /^[ \t\r\n]*/u))}{${code}}${keep(edge(run.at(-1), run.at(-2), /[ \t\r\n]*$/u))}`, element });
    }
  }
  // Une phrase contenue dans une autre déjà reprise ne se reprend pas deux fois.
  const outer = edits.filter(edit => !edits.some(other => other !== edit && within(edit, other)));
  for (const { start, end, code } of outer.sort((a, b) => b.start - a.start)) source = source.slice(0, start) + code + source.slice(end);
  writeFileSync(join(root, path), withImports(source, path));
  console.log(`${path} : ${outer.length} enrobés, ${left.length} à reprendre`);
  for (const zero of zeros) console.log(`    zéro ? ${zero.slice(0, 200)}`);
}

/** Importe ce que le fichier emploie ; relancer `wrap` après une reprise à la main complète ainsi les imports. */
function withImports(source, path) {
  const uses = name => new RegExp(`(?<![\\w.'])${name}\\(`, 'u').test(source) && !new RegExp(`(const|function) ${name}\\b`, 'u').test(source);
  const formats = /(localeCompare\([^)]*, |Intl\.\w+\(|toLocale\w+\()locale\b/u.test(source);
  return withImport(withImport(source, path, 'text.ts', [...['plural', 't', 'tc'].filter(uses), ...(formats ? ['locale'] : [])]), path, 'rich', uses('rich') ? ['rich'] : []);
}

function withImport(source, path, module, names) {
  const known = new RegExp(`import \\{([^}]*)\\} from '[^']*i18n/${module.replace('.', '\\.')}';`, 'u').exec(source);
  const all = [...new Set([...(known?.[1].split(',').map(name => name.trim()).filter(Boolean) ?? []), ...names])].sort();
  if (!names.length || known && all.length === known[1].split(',').length) return source;
  const folder = relative(dirname(path), catalogueFolder).replaceAll('\\', '/');
  const line = `import { ${all.join(', ')} } from '${folder.startsWith('.') ? folder : `./${folder}`}/${module}';`;
  if (known) return source.slice(0, known.index) + line + source.slice(known.index + known[0].length);
  const last = [...source.matchAll(/^import [^;]*;\r?\n/gmu)].at(-1);
  const at = last ? last.index + last[0].length : 0;
  return source.slice(0, at) + line + (source.includes('\r\n') ? '\r\n' : '\n') + source.slice(at);
}

function missing(language = 'en') {
  const known = new Set(readCatalogues(language).flatMap(({ texts }) => Object.keys(texts)));
  const list = [...new Map(requiredCalls(inspect(), listed(json(pendingFile)).files).filter(call => !known.has(call.key)).map(call => [call.key, call])).values()];
  mkdirSync(join(root, '.local'), { recursive: true });
  save(`.local/textes-${language}.json`, list.map(({ key: text, plural }) => ({ text, plural })));
  let path = '';
  for (const [index, call] of list.entries()) {
    if (call.path !== path) { path = call.path; console.log(`# ${path}`); }
    console.log(`${index + 1}\t${call.key}`);
  }
}

function add(language, name) {
  const list = json(`.local/textes-${language}.json`);
  const path = `${catalogueFolder}/${language}/${basename(name, '.json')}.json`;
  const texts = existsSync(join(root, path)) ? json(path) : {};
  const forms = new Intl.PluralRules(language).resolvedOptions().pluralCategories;
  let count = 0;
  for (const line of readFileSync(0, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    const [, number, translation] = /^(\d+)\t(.+)$/u.exec(line) ?? [];
    const item = list[Number(number) - 1];
    if (!item) throw new Error(`Ligne illisible : ${line}`);
    const parts = translation.split(' | ');
    if (item.plural && parts.length !== forms.length) throw new Error(`Formes attendues (${forms.join(', ')}) : ${line}`);
    texts[item.text] = item.plural ? Object.fromEntries(forms.map((form, index) => [form, parts[index]])) : translation;
    count++;
  }
  save(path, sorted(texts));
  console.log(`${path} : ${count} ajoutées, ${Object.keys(texts).length} en tout`);
}

function list(argument) {
  const { path, from, to } = target(argument);
  const { hard, faults } = readTexts(path, read(path));
  for (const { line, text } of [...hard, ...faults].filter(item => item.line >= from && item.line <= to)) console.log(`${path}:${line}\t${text.trim().slice(0, 140)}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [command, ...rest] = process.argv.slice(2);
  if (command === 'check') check();
  else if (command === 'record') record();
  else if (command === 'list' && rest.length) rest.forEach(list);
  else if (command === 'wrap' && rest.length) rest.forEach(wrap);
  else if (command === 'missing') missing(rest[0]);
  else if (command === 'add' && rest.length === 2) add(...rest);
  else { console.error('usage : node scripts/texts.mjs check | record | list <fichier> | wrap <fichier> | missing [langue] | add <langue> <catalogue>'); process.exitCode = 2; }
}
