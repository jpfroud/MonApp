/**
 * Base d’essai d’une grande organisation : comptes, espaces, salons, tableaux, annuaire. Tout est inventé et rejouable ;
 * la même graine redonne les mêmes identifiants. Les lignes sont écrites directement, au format exact du serveur.
 *
 *   node scripts/organization-fixture.mjs --database /tmp/organisation --accounts 5000 --boards 20000
 */
import { createHash } from 'node:crypto';
import { existsSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { beginTransaction, commitTransaction, openDatabase } from '../server/database.mjs';
import { createStore } from '../server/store.mjs';

export const fixtureDirectory = Object.freeze({
  id: '10000000-0000-4000-8000-000000000001', oidcIssuer: 'https://127.0.0.1:4494/annuaire',
});
export const fixtureSeed = 'canevif-organisation-1';
const hash = text => createHash('sha256').update(`${fixtureSeed}:${text}`).digest('hex');
export function fixtureId(kind, index) {
  const h = hash(`${kind}:${index}`);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
}
export const fixtureEmail = index => `personne-${index}@example.test`;

const firstNames = ['Alix', 'Camille', 'Dominique', 'Noé', 'Sacha', 'Morgan', 'Léa', 'Élie', 'Claude', 'Andréa', 'Maxime', 'Charlie', 'Loïs', 'Eden', 'Ange', 'Yaël'];
const syllables = ['ba', 'ce', 'di', 'fo', 'gu', 'la', 'mé', 'ni', 'po', 'ru', 'sa', 'té', 'vi', 'zo', 'cha', 'bri', 'dro', 'flu', 'gra', 'plé'];
const common = ['projet', 'réunion', 'objectif', 'équipe', 'budget', 'risque', 'client', 'délai', 'décision', 'note', 'idée', 'question', 'action', 'suite', 'service', 'besoin'];

function random(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

/** Espaces de 150 membres (200 pour le premier, celui de l’annuaire), cinq salons de 30 membres, 100 tableaux chacun. */
export function fixturePlan({ accounts, boards, groups = 500, objects = 8 }) {
  const organizations = Math.max(2, Math.min(Math.floor(boards / 200), Math.max(100, Math.ceil(accounts / 112))));
  return { accounts, boards, groups, objects, organizations, organizationMembers: Math.min(150, accounts), organizationBoards: 100,
    spaces: 5, spaceMembers: 30, spaceBoards: 15, guests: 4, groupMembers: Math.min(60, accounts) };
}

export function buildOrganizationFixture(path, options, { now = Date.now() } = {}) {
  if (existsSync(path)) throw new Error(`La base existe déjà : ${path}`);
  const plan = fixturePlan(options);
  createStore(path).close();
  const db = openDatabase(path);
  const pick = random(43);
  const below = count => Math.floor(pick() * count);
  const words = Array.from({ length: 4000 }, () => Array.from({ length: 2 + below(3) }, () => syllables[below(syllables.length)]).join(''));
  const word = () => pick() < 0.35 ? common[below(common.length)] : words[Math.floor(words.length * pick() ** 2)];
  const sentence = count => Array.from({ length: count }, word).join(' ');
  const time = daysAgo => new Date(now - daysAgo * 86_400_000).toISOString();
  const users = Array.from({ length: plan.accounts }, (_, index) => fixtureId('compte', index));
  const totals = { boardMembers: 0, objects: 0, organizationMembers: 0 };

  const served = /^postgres(?:ql)?:/u.test(path); // Une base PostgreSQL déjà migrée : elle vérifie ses clés à chaque ligne, et ces réglages n’y ont pas de sens.
  if (!served) db.exec('PRAGMA foreign_keys = OFF; PRAGMA synchronous = OFF; PRAGMA cache_size = -400000');
  beginTransaction(db, 'DEFERRED');
  const insert = (table, columns) => db.prepare(`INSERT INTO ${table} (${columns}) VALUES (${columns.split(',').map(() => '?').join(', ')})`);
  const row = {
    user: insert('users', 'id, name, email, password_hash'),
    identity: insert('oidc_identities', 'issuer, subject, user_id, linked_at'),
    managed: insert('scim_directory_users', 'user_id, directory_id, external_id, active, created_at, last_modified'),
    organization: insert('organizations', 'id, name'),
    member: insert('organization_members', 'organization_id, user_id, role'),
    space: insert('private_spaces', 'id, organization_id, name'),
    spaceMember: insert('private_space_members', 'organization_id, space_id, user_id, role'),
    board: insert('boards', 'id, name, owner_id, revision, created_at, updated_at, thumbnail_color'),
    boardMember: insert('board_members', 'board_id, user_id, role'),
    scope: insert('board_draft_scopes', 'board_id, user_id, draft_scope'),
    placement: insert('organization_boards', 'board_id, organization_id, space_id'),
    favorite: insert('board_favorites', 'board_id, user_id'),
    object: insert('board_objects', 'board_id, id, payload, created_revision'),
    operation: insert('board_operations', 'board_id, revision, user_id, operation_id, payload, created_at'),
    document: insert('library_search_documents', 'document_id, board_id, kind, source_id'),
    text: insert('library_search_fts', 'rowid, body'),
    generation: insert('library_search_object_generations', 'board_id, version'),
    group: insert('scim_groups', 'directory_id, id, display_name, name_key, external_id, created_at, last_modified'),
    groupMember: insert('scim_group_members', 'directory_id, group_id, user_id'),
  };
  const created = time(400);
  const password = `${'0'.repeat(32)}:${'0'.repeat(128)}`;
  for (const [index, id] of users.entries()) {
    const name = `${firstNames[index % firstNames.length]} ${words[(index * 7) % words.length].replace(/^./u, letter => letter.toUpperCase())}`;
    row.user.run(id, name, fixtureEmail(index), password);
    row.identity.run(fixtureDirectory.oidcIssuer, `sujet-${index}`, id, created);
  }

  const organizations = Array.from({ length: plan.organizations }, (_, index) => {
    const id = fixtureId('espace', index);
    const size = index === 0 ? Math.min(200, plan.accounts) : plan.organizationMembers;
    const start = index === 0 ? 0 : 200 + (index - 1) * plan.organizationMembers;
    const members = Array.from({ length: size }, (_, order) => users[(start + order) % plan.accounts]);
    row.organization.run(id, `Direction ${index + 1} ${words[index % words.length]}`);
    members.forEach((user, order) => row.member.run(id, user, order ? 'member' : 'owner'));
    totals.organizationMembers += size;
    const spaces = Array.from({ length: plan.spaces }, (_, order) => {
      const space = fixtureId('salon', index * plan.spaces + order);
      row.space.run(space, id, `Salon ${order + 1}`);
      const people = members.slice(1 + order * plan.spaceMembers, 1 + (order + 1) * plan.spaceMembers);
      for (const user of people) row.spaceMember.run(id, space, user, 'editor');
      return { id: space, people };
    });
    return { id, members, spaces };
  });
  db.prepare('INSERT INTO scim_directories (id, organization_id, oidc_issuer) VALUES (?, ?, ?)')
    .run(fixtureDirectory.id, organizations[0].id, fixtureDirectory.oidcIssuer);
  for (const [index, id] of users.entries()) row.managed.run(id, fixtureDirectory.id, `sujet-${index}`, 1, created, created);
  for (let index = 0; index < plan.groups; index += 1) {
    const id = fixtureId('groupe', index);
    const name = `Service ${String(index + 1).padStart(5, '0')}`;
    row.group.run(fixtureDirectory.id, id, name, name.toLowerCase(), `groupe-${index}`, created, created);
    const members = new Set();
    while (members.size < plan.groupMembers) members.add(users[below(plan.accounts)]);
    for (const user of members) row.groupMember.run(fixtureDirectory.id, id, user);
  }

  const inOrganizations = plan.organizations * plan.organizationBoards;
  let documentId = 0;
  for (let index = 0; index < plan.boards; index += 1) {
    const id = fixtureId('tableau', index);
    // Les tableaux d’espace et personnels alternent dans le temps, comme l’index de recherche.
    const slot = Math.floor(index * inOrganizations / plan.boards);
    const placed = slot !== Math.floor((index + 1) * inOrganizations / plan.boards);
    const organization = placed && organizations[slot % plan.organizations];
    const order = Math.floor(slot / plan.organizations);
    const space = organization && organization.spaces[Math.floor(order / plan.spaceBoards)];
    const owner = organization ? (space ? space.people[order % space.people.length] : organization.members[order % organization.members.length])
      : users[below(plan.accounts)];
    const age = 400 * (1 - index / plan.boards);
    const updated = time(age * pick());
    const name = `${sentence(3)} ${index + 1}`;
    row.board.run(id, name, owner, plan.objects, time(age), updated, '#c7e9e0');
    const members = new Map([[owner, 'owner']]);
    if (space) for (const user of space.people) if (user !== owner) members.set(user, 'editor');
    if (!organization) while (members.size < Math.min(plan.guests + 1, plan.accounts)) {
      const user = users[below(plan.accounts)];
      if (!members.has(user)) members.set(user, members.size === 1 ? 'viewer' : 'editor');
    }
    for (const [user, role] of members) {
      row.boardMember.run(id, user, role);
      if (role !== 'viewer') row.scope.run(id, user, hash(`portée:${index}:${user}`).slice(0, 32));
    }
    totals.boardMembers += members.size;
    if (index % 9 === 0) row.favorite.run(id, owner);
    if (organization) row.placement.run(id, organization.id, space?.id ?? null);
    row.document.run(++documentId, id, 'board', id);
    row.text.run(documentId, name);
    let last;
    for (let item = 0; item < plan.objects; item += 1) {
      const object = { id: fixtureId('objet', `${index}:${item}`), type: 'sticky', x: (item % 40) * 190, y: Math.floor(item / 40) * 170,
        w: 150, h: 132, text: sentence(8), color: '#fff1aa' };
      row.object.run(id, object.id, JSON.stringify(object), item + 1);
      row.document.run(++documentId, id, 'object', object.id);
      row.text.run(documentId, object.text);
      last = object;
    }
    totals.objects += plan.objects;
    if (!last) continue;
    row.generation.run(id, plan.objects);
    // Une seule écriture gardée par tableau : la dernière, que l’accueil lit. Une vraie base en garde bien plus.
    const operationId = fixtureId('écriture', index);
    row.operation.run(id, plan.objects, owner, operationId, JSON.stringify({ id: operationId, kind: 'create', object: last }), updated);
  }
  commitTransaction(db);
  if (served) { db.close(); return { path, ...plan, ...totals }; }
  db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  if (db.prepare('PRAGMA foreign_key_check').get()) throw new Error('La base d’essai contient une référence orpheline.');
  db.close();
  return { path, ...plan, ...totals, bytes: statSync(path).size };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const { values } = parseArgs({ options: {
    database: { type: 'string' }, accounts: { type: 'string', default: '5000' }, boards: { type: 'string', default: '20000' },
    groups: { type: 'string', default: '500' }, objects: { type: 'string', default: '8' },
  } });
  if (!values.database) throw new Error('--database est requis.');
  const [accounts, boards, groups, objects] = ['accounts', 'boards', 'groups', 'objects'].map(name => {
    const value = Number(values[name]);
    if (!Number.isInteger(value) || value < 0 || value > 1_000_000) throw new Error(`${name} : nombre entier attendu.`);
    return value;
  });
  const started = performance.now();
  const report = buildOrganizationFixture(resolve(values.database), { accounts, boards, groups, objects });
  console.log(JSON.stringify({ ...report, seconds: Math.round((performance.now() - started) / 1000) }, null, 2));
}
