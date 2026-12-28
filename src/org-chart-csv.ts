import { csvLiteral } from '../server/csv-text.mjs';
import { shownFigure } from '../server/drawing-looks.mjs';
import { connectionStyle } from './connection-line.ts';
import { boardDiagramLimit, type MermaidEdge, type MermaidNode } from './mermaid-flowchart.ts';
import { mermaidFlowchartObjects } from './mermaid-layout.ts';
import type { BoardObject } from './model';
import { readDelimitedRows, tableToCsv } from './table.ts';
import { t } from './i18n/text.ts';

export const orgChartCsvByteLimit = 64 * 1024;
const personLimit = 100;
const displayLimit = 100;
const idLimit = 128;
const columns = new Map([
  // hors traduction : en-têtes de colonnes lus dans le fichier, en français comme en anglais.
  ['personid', 'id'], ['work email', 'id'], ['identifiant', 'id'],
  // hors traduction : autres en-têtes lus.
  ['supervisorid', 'manager'], ['manager email address', 'manager'], ['responsable', 'manager'],
  ['name', 'name'], ['nom', 'name'],
  // hors traduction : autres en-têtes lus.
  ['title', 'title'], ['job title', 'title'], ['fonction', 'title'],
]);

interface Person {
  id: string;
  managerId: string;
  name: string;
  title: string;
}

function validatePerson(person: Person): Person {
  const { id, managerId, name, title } = person;
  if (!id || id.length > idLimit || managerId.length > idLimit || /[\s\p{Cc}]/u.test(id + managerId)) {
    throw new Error(t('Utilisez des identifiants sans espaces de 128 caractères au plus.'));
  }
  if (!name || name.length > displayLimit || title.length > displayLimit || /\p{Cc}/u.test(name + title)) {
    throw new Error(t('Le nom est obligatoire. Le nom et la fonction tiennent chacun sur une ligne de 100 caractères au plus.'));
  }
  return person;
}

function readTeam(input: string): Person[] {
  if (input.length > orgChartCsvByteLimit || new TextEncoder().encode(input).byteLength > orgChartCsvByteLimit) {
    throw new Error(t('Le CSV de l’organigramme dépasse 64 Kio.'));
  }
  const csv = input.replace(/^\uFEFF/u, '');
  if (!csv.trim()) throw new Error(t('Ajoutez un CSV contenant au moins une personne.'));

  for (const delimiter of [',', ';'] as const) {
    const rows = readDelimitedRows(csv, delimiter);
    if (!rows) continue;
    const [header, ...data] = rows;
    const fields = header.map(cell => columns.get(cell.trim().toLowerCase()));
    if (fields.some(field => field === undefined) || new Set(fields).size !== fields.length
      || !fields.includes('id') || !fields.includes('manager') || !fields.includes('name')) continue;

    const records = data.filter(row => row.length !== 1 || row[0].trim());
    if (!records.length) throw new Error(t('Ajoutez au moins une personne sous les en-têtes.'));
    if (records.length > personLimit) throw new Error(t('L’organigramme accepte au plus 100 personnes.'));
    return records.map(row => {
      if (row.length !== fields.length) throw new Error(t('Chaque ligne de personne doit avoir les mêmes colonnes que l’en-tête.'));
      const read = (field: string) => (row[fields.indexOf(field)] ?? '').trim().normalize('NFC');
      return validatePerson({ id: read('id'), managerId: read('manager'), name: read('name'), title: read('title') });
    });
  }
  throw new Error(t('Vérifiez les en-têtes et les guillemets du CSV. Utilisez les colonnes affichées dans le formulaire.'));
}

function checkHierarchy(people: Person[]) {
  const byId = new Map(people.map(person => [person.id, person]));
  if (byId.size !== people.length) throw new Error(t('Chaque identifiant de personne doit être unique.'));
  for (const { managerId } of people) {
    if (managerId && !byId.has(managerId)) throw new Error(t('Chaque responsable indiqué doit figurer dans le CSV.'));
  }
  const confirmed = new Set<string>();
  for (const person of people) {
    const chain = new Set<string>();
    let current: Person | undefined = person;
    while (current && !confirmed.has(current.id)) {
      if (chain.has(current.id)) throw new Error(t('La hiérarchie contient un cycle de responsables.'));
      chain.add(current.id);
      current = byId.get(current.managerId);
    }
    for (const id of chain) confirmed.add(id);
  }
}

function hierarchyPreorder(people: Person[]) {
  const children = new Map<string, Person[]>();
  for (const person of people) {
    const siblings = children.get(person.managerId);
    if (siblings) siblings.push(person);
    else children.set(person.managerId, [person]);
  }

  // The graph layout keeps input order within a level.
  const ordered: Person[] = [];
  function visit(managerId: string) {
    for (const person of children.get(managerId) ?? []) {
      ordered.push(person);
      visit(person.id);
    }
  }
  visit('');
  return ordered;
}

export function orgChartPreviewLabels(people: readonly Person[]): Map<string, string> {
  const counts = new Map<string, number>();
  for (const { name } of people) counts.set(name, (counts.get(name) ?? 0) + 1);
  return new Map(people.map(({ id, name }) => [id, (counts.get(name) ?? 0) > 1 ? name + ' (' + id + ')' : name]));
}

export function boardSelectionOrgChartCsv(selection: readonly BoardObject[]): string {
  if (!selection.length || selection.length > boardDiagramLimit) {
    throw new Error(t('Sélectionnez entre 1 et 200 formes et connecteurs pour l’organigramme.'));
  }
  const ids = new Set<string>();
  const nodes: BoardObject[] = [];
  const connectors: BoardObject[] = [];
  for (const object of selection) {
    if (ids.has(object.id)) throw new Error(t('La sélection contient un objet en double.'));
    ids.add(object.id);
    if (object.type === 'connector') {
      connectors.push(object);
    } else {
      if (object.type !== 'rect' || object.mindMapParentId !== undefined
        || shownFigure(object) || object.shape && object.shape !== 'rectangle' && object.shape !== 'rounded-rectangle') {
        throw new Error(t('Sélectionnez des rectangles et leurs connecteurs pour exporter l’organigramme.'));
      }
      nodes.push(object);
    }
  }
  if (!nodes.length || nodes.length > personLimit) {
    throw new Error(t('L’organigramme accepte de 1 à 100 personnes.'));
  }

  nodes.sort((left, right) => left.x - right.x || (left.id < right.id ? -1 : 1));
  const people = nodes.map(({ id, text = '' }) => {
    const [name, title = '', ...extra] = text.replace(/\r\n/g, '\n').split('\n');
    if (extra.length || name !== name.trim().normalize('NFC') || title !== title.trim().normalize('NFC')
      || text.endsWith('\n')) {
      throw new Error(t('Chaque rectangle doit contenir le nom sur la première ligne et, éventuellement, la fonction sur la seconde.'));
    }
    return validatePerson({ id, managerId: '', name, title });
  });
  const byId = new Map(people.map(person => [person.id, person]));
  for (const connector of connectors) {
    const manager = byId.get(connector.fromId ?? '');
    const person = byId.get(connector.toId ?? '');
    if (!manager || !person) throw new Error(t('Sélectionnez les deux rectangles de chaque connecteur.'));
    const { lineStartArrow, linePattern } = connectionStyle(connector);
    if (connector.cardDependency || connector.text?.trim() || lineStartArrow !== 'none' || linePattern !== 'solid') {
      throw new Error(t('Utilisez des connecteurs hiérarchiques sans libellé, en trait continu et orientés du responsable vers la personne.'));
    }
    if (person.managerId) throw new Error(t('Chaque personne doit recevoir un seul lien de responsable.'));
    person.managerId = manager.id;
  }

  checkHierarchy(people);
  const rows = hierarchyPreorder(people).map(person => [person.id, person.managerId, person.name, person.title]);
  if (rows.some(row => row.some(value => csvLiteral(value) !== value))) {
    throw new Error(t('Un identifiant, un nom ou une fonction ressemble à une formule de tableur. Corrigez la valeur pour conserver son texte à la réimportation.'));
  }
  // hors traduction : en-têtes que l’import relit quelle que soit la langue.
  const csv = tableToCsv([['PersonID', 'SupervisorID', 'Name', 'Title'], ...rows]);
  if (new TextEncoder().encode(csv).byteLength > orgChartCsvByteLimit) {
    throw new Error(t('Le CSV de l’organigramme dépasse 64 Kio.'));
  }
  return csv;
}

export function orgChartFromCsv(input: string, id?: () => string) {
  const team = readTeam(input);
  checkHierarchy(team);
  const people = hierarchyPreorder(team);
  const nodes: MermaidNode[] = people.map(person => ({
    id: person.id, label: person.title ? person.name + '\n' + person.title : person.name, shape: 'rounded',
  }));
  const edges: MermaidEdge[] = people.filter(person => person.managerId).map(person => ({
    from: person.managerId, to: person.id, style: 'plain',
  }));
  if (nodes.length + edges.length > boardDiagramLimit) throw new Error(t('L’organigramme est trop grand pour une insertion.'));
  return { people, objects: mermaidFlowchartObjects({ direction: 'TB', nodes, edges }, id) };
}
