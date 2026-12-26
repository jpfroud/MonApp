import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { crc32, deflateSync, inflateSync } from 'node:zlib';
import { drawingOffset, namesItsIcon, pictogramColor, recolorPictogram } from '../../server/icons/color.mjs';
import { iconRows } from '../../server/icons/drawing.mjs';
import { iconPaths } from '../../server/icons/library.mjs';
import { encodeIcon, maxIconLength } from '../../server/icons/png.mjs';
import { loadIconPaths } from '../../server/icons/shards.mjs';
import { isPictogram, recolorsPictogram } from '../../server/pictogram-png.mjs';
import { commonIcons, iconCategories } from '../../src/icon-library/catalog.ts';
import { searchIcons } from '../../src/icon-library/search.ts';
import { firstIds, libraryIcon } from '../support/icons.mjs';

const icons = iconCategories.flatMap(category => category.icons);
const labels = query => searchIcons(query).icons.map(icon => icon.label);

/** Blocs d’un PNG relus par Node, sans le code testé. */
function blocks(url) {
  const bytes = Buffer.from(url.split(',')[1], 'base64');
  assert.equal(bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  const result = [];
  for (let at = 8; at < bytes.length;) {
    const end = at + 12 + bytes.readUInt32BE(at);
    assert.equal(bytes.readUInt32BE(end - 4), crc32(bytes.subarray(at + 4, end - 4)));
    result.push({ type: bytes.toString('latin1', at + 4, at + 8), data: bytes.subarray(at + 8, end - 4) });
    at = end;
  }
  return result;
}
/** Une image aux sommes de contrôle justes, faite de blocs choisis. */
function png(list) {
  return 'data:image/png;base64,' + Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), ...list.map(({ type, data }) => {
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
    const sizes = Buffer.alloc(8);
    sizes.writeUInt32BE(data.length);
    sizes.writeUInt32BE(crc32(body), 4);
    return Buffer.concat([sizes.subarray(0, 4), body, sizes.subarray(4)]);
  })]).toString('base64');
}

test('chaque icône a un nom français unique, des synonymes, une catégorie et un tracé', async () => {
  assert.ok(icons.length > 2_500);
  assert.equal(new Set(icons.map(icon => icon.id)).size, icons.length);
  assert.equal(new Set(icons.map(icon => icon.label.toLowerCase())).size, icons.length);
  for (const { id, label, synonyms } of icons) {
    assert.match(id, /^[a-z\d]+(?:-[a-z\d]+)*$/u);
    assert.ok(label.length <= 40 && /^[\p{Lu}\d]/u.test(label) && !/[.'"]|\s$/u.test(label), label);
    assert.ok(synonyms.length > 2, id);
  }
  assert.deepEqual(new Set(iconPaths.keys()), new Set(icons.map(icon => icon.id)));
  assert.equal(commonIcons.length, 30);
  assert.ok(commonIcons.every(icon => icons.includes(icon)));
  for (const id of firstIds) assert.ok(iconPaths.has(id), id);
  // Les lots chargés par le navigateur couvrent la liste du serveur, sans répéter un tracé.
  const shards = await Promise.all(['courantes', ...iconCategories.map(category => category.id)].map(loadIconPaths));
  assert.deepEqual(Object.keys(shards[0]), commonIcons.map(icon => icon.id));
  assert.deepEqual(shards.flatMap(Object.entries), [...iconPaths]);
  assert.equal(readdirSync(new URL('../../server/icons/paths', import.meta.url)).length, shards.length);
});

test('la bibliothèque ne contient aucune marque', () => {
  const brands = /^(?:tb-)?(?:brand|bluetooth|creative-commons|github|gitlab|figma|slack|facebook|instagram|twitter|linkedin|youtube|chrome|apple-logo|airplay)/u;
  assert.deepEqual(icons.filter(icon => brands.test(icon.id)).map(icon => icon.id), []);
});

test('chaque icône donne un PNG lisible, au dessin fixé une fois pour toutes, que le serveur reconnaît et recolore', () => {
  const pictures = createHash('sha256');
  for (const id of [...iconPaths.keys()].sort()) {
    const url = libraryIcon(id, '#09eAf0');
    assert.ok(url.length <= maxIconLength, id);
    const [header, palette, opacities, name, pixels, end, ...rest] = blocks(url);
    assert.deepEqual([header, palette, opacities, name, pixels, end].map(block => block.type), ['IHDR', 'PLTE', 'tRNS', 'tEXt', 'IDAT', 'IEND']);
    assert.equal(rest.length, 0);
    assert.equal(header.data.toString('hex'), '000000c0000000c00403000000');
    assert.equal(palette.data.toString('hex'), '09eaf0'.repeat(16));
    assert.deepEqual([...opacities.data], Array.from({ length: 15 }, (_, index) => index * 17));
    assert.equal(name.data.toString('latin1'), 'Icon\0' + id);
    const rows = inflateSync(pixels.data);
    assert.equal(rows.length, 192 * 97);
    assert.ok(rows.includes(0xff), id);
    pictures.update(rows);
    assert.equal(pictogramColor(url), '#09eaf0');
    assert.equal(namesItsIcon(url), true);
    const next = recolorPictogram(url, '#d03a54');
    assert.equal(next.slice(drawingOffset), url.slice(drawingOffset));
    assert.equal(recolorsPictogram(url, next), true, id);
  }
  // Une icône déjà posée ne se recolore que si ses pixels restent ceux-ci. Ajouter une icône change l’empreinte, pas les dessins existants :
  // une icône redessinée reçoit donc un nouvel identifiant.
  assert.equal(pictures.digest('hex'), 'fb59bbee848df582056573b4ef4787104c05bf752fa64566ae300b0a31ac8aa2');
});

test('le serveur refuse un identifiant inconnu, un dessin retouché et tout ce qui n’est pas ce PNG', () => {
  const url = libraryIcon('rocket', '#243e52');
  const original = blocks(url);
  const change = (type, data) => png(original.map(block => block.type === type ? { type, data } : block));
  assert.equal(png(original), url);
  assert.equal(isPictogram(url), true);
  // Les mêmes pixels, compressés autrement, restent la même icône.
  const rows = Buffer.from(iconRows(iconPaths.get('rocket')));
  assert.equal(isPictogram(change('IDAT', deflateSync(rows, { level: 1 }))), true);

  const retouched = Buffer.from(rows);
  retouched[97 * 100 + 50] ^= 0x01;
  const packed = deflateSync(rows);
  const wrongSum = Buffer.from(packed);
  wrongSum[wrongSum.length - 1] ^= 1;
  const refused = {
    'un pixel changé': change('IDAT', deflateSync(retouched)),
    'une ligne de moins': change('IDAT', deflateSync(rows.subarray(97))),
    'une ligne de plus': change('IDAT', deflateSync(Buffer.concat([rows, rows.subarray(0, 97)]))),
    'une image qui gonfle': change('IDAT', deflateSync(Buffer.alloc(3_000_000), { level: 9 })),
    'une somme fausse': change('IDAT', wrongSum),
    'des octets cachés avant la somme': change('IDAT', Buffer.concat([packed.subarray(0, -4), Buffer.alloc(8, 65), packed.subarray(-4)])),
    'des octets cachés après la somme': change('IDAT', Buffer.concat([packed, Buffer.alloc(8, 65)])),
    'des pixels illisibles': change('IDAT', Buffer.alloc(200, 7)),
    'aucun pixel': change('IDAT', Buffer.alloc(0)),
    'l’identifiant d’une autre icône': change('tEXt', Buffer.from('Icon\0heart')),
    'un identifiant inconnu': change('tEXt', Buffer.from('Icon\0fusee-maison')),
    'un identifiant vide': change('tEXt', Buffer.from('Icon\0')),
    'un nom hérité': change('tEXt', Buffer.from('Icon\0__proto__')),
    'un constructeur': change('tEXt', Buffer.from('Icon\0constructor')),
    'un autre mot-clé': change('tEXt', Buffer.from('Nom\0rocket')),
    'd’autres opacités': change('tRNS', Buffer.alloc(15, 255)),
    'un bloc de trop': png([...original.slice(0, 4), { type: 'tEXt', data: Buffer.from('Note\0cachée') }, ...original.slice(4)]),
    'un bloc en moins': png(original.filter(block => block.type !== 'tEXt')),
    'des octets après la fin': url.slice(0, -4) + Buffer.concat([Buffer.from(url.slice(-4), 'base64'), Buffer.from('suite')]).toString('base64'),
    'une écriture non canonique': url.replace(/=*$/u, '') + '====',
    'une image coupée': url.slice(0, drawingOffset + 60),
    'les bons pixels, trop longs': change('IDAT', deflateSync(rows, { level: 0 })),
    'un identifiant trop long': change('tEXt', Buffer.from('Icon\0rocket' + 'a'.repeat(6000))),
    'un SVG': 'data:image/svg+xml;base64,PHN2Zy8+',
    'le tracé seul': iconPaths.get('rocket'),
  };
  for (const [name, value] of Object.entries(refused)) {
    assert.equal(isPictogram(value), false, name);
    assert.equal(recolorsPictogram(value, value), false, name);
    assert.equal(recolorsPictogram(url, value), false, name);
  }
  assert.equal(recolorsPictogram(url, libraryIcon('heart', '#d03a54')), false);
  assert.throws(() => encodeIcon('rocket', 'M0 0A1 1 0 0 0 1 1', '#243e52'), RangeError);
  assert.throws(() => encodeIcon('rocket', iconPaths.get('rocket'), 'red'), RangeError);
});

test('une image piégée ne coûte guère plus au serveur qu’une icône', () => {
  const url = libraryIcon('rocket', '#243e52');
  const pixels = deflateSync(Buffer.alloc(4_200_000), { level: 9 });
  const bomb = png(blocks(url).map(block => block.type === 'IDAT' ? { ...block, data: pixels } : block));
  assert.ok(bomb.length > 5_500 && bomb.length <= maxIconLength);
  const cost = value => Math.min(...Array.from({ length: 5 }, () => {
    const start = performance.now();
    for (let turn = 0; turn < 20; turn++) recolorsPictogram(value, recolorPictogram(value, '#d03a54'));
    return performance.now() - start;
  }));
  // Décompresser ses 4 Mo en entier demandait trente fois plus de temps.
  assert.ok(cost(bomb) < 8 * cost(url));
});

test('la recherche ignore accents, majuscules, ligatures et pluriel', () => {
  for (const [queries, label] of [
    [['étoile', 'etoile', 'ÉTOILES', '  Etoile '], 'Étoile'],
    [['cœur', 'coeur', 'COEURS'], 'Cœur'],
    [['cheval', 'chevaux'], 'Cheval'],
    [['journal', 'journaux'], 'Journal'],
    [['clé', 'cle', 'clés'], 'Clé'],
    [['bureau', 'Bureaux'.normalize('NFD')], 'Bureau'],
    [['équipe', 'l’équipe', "l'equipe", 'les équipes'], 'Équipe'],
  ]) for (const query of queries) assert.equal(labels(query)[0], label, query);
  // Un accent tapé départage deux mots. Sans accent, les deux conviennent.
  assert.ok(labels('marché').indexOf('Magasin') < labels('marché').findIndex(label => label.startsWith('Marche-arrêt')));
  assert.equal(labels('dé')[0], 'Dé sur un');
});

test('les synonymes, l’anglais et plusieurs mots se combinent, les meilleurs résultats d’abord', () => {
  for (const [query, label] of [['idée', 'Ampoule'], ['light-bulb', 'Ampoule'], ['  IDEE   light bulb ', 'Ampoule'], ['remue-méninges', 'Ampoule'],
    ['team', 'Équipe'], ['fusée', 'Fusée'], ['maison', 'Maison'], ['voiture', 'Voiture'], ['vélo', 'Vélo'], ['éolienne', 'Éolienne'],
    ['feu tricolore', 'Feux de circulation'], ['calendrier validé', 'Calendrier avec coche'], ['réunion d’équipe', 'Équipe'],
    // Les mots de liaison ne comptent pas.
    ['flèche vers la droite', 'Flèche vers la droite'], ['flèche gauche', 'Flèche vers la gauche'], ['notre équipe', 'Équipe'], ['nuage', 'Nuage']]) {
    assert.equal(labels(query)[0], label, query);
  }
  // Un mot entier passe devant les mots qui commencent par lui, même parmi les icônes courantes.
  assert.ok(labels('or').indexOf('Coffre au trésor') < labels('or').indexOf('Ordinateur'));
  assert.equal(labels('import')[0], 'Importer');
  assert.ok(labels('risque').includes('Alerte'));
  assert.ok(!labels('vélo').includes('Enveloppe'));
  assert.ok(labels('transports').length >= 80, 'le nom d’une catégorie en donne toutes les icônes');
  assert.equal(searchIcons('calendrier validé').near, false);
});

test('un mot composé se trouve avec, sans ou à la place du trait d’union, et les mots anglais d’atelier aussi', () => {
  const firsts = { 'post-it post-its postit': 'Note', 'week-end weekend': 'Palmier', 'plug-in plug-ins plugin': 'Pièce de puzzle', 'start-up start-ups startup': 'Fusée',
    'micro-ondes microondes': 'Four à micro-ondes', 'porte-monnaie portemonnaie': 'Portefeuille', 'to-do todo': 'Liste', 'login log-in': 'Connexion',
    'smiley émoji': 'Sourire', 'rdv': 'Calendrier', 'back-up backup': 'Sauvegarde de base de données', 'check-up checkup': 'Fiche de bilan médical',
    'feed-back feedback': 'Bulle' };
  for (const [words, label] of Object.entries(firsts)) for (const word of words.split(' ')) {
    assert.ok(searchIcons(word).icons.slice(0, 2).some(icon => icon.label === label), word);
  }
  assert.deepEqual(searchIcons('to do list').icons.slice(0, 2).map(icon => icon.id).sort(), ['list-checks', 'list-todo']);
});

test('sans icône pour tous les mots, la recherche propose les plus proches ; sans aucun mot connu, rien', () => {
  const { icons: close, near } = searchIcons('réunion zoologique');
  assert.equal(near, true);
  assert.deepEqual(close, searchIcons('réunion').icons);
  for (const query of ['xyzw', '架空', '???', '-']) assert.deepEqual(searchIcons(query).icons, [], query);
});

test('un texte collé dans la recherche compte pour ses douze premiers mots', () => {
  const after = count => searchIcons([...Array.from({ length: count }, (_, index) => 'motinconnu' + index), 'voiture'].join(' '));
  assert.deepEqual(after(11), { icons: searchIcons('voiture').icons, near: true });
  for (const count of [12, 5_000]) assert.deepEqual(after(count), { icons: [], near: true });
});

test('les mots d’atelier les plus courants trouvent une icône', () => {
  const words = `idée risque objectif équipe réunion vote décision question problème alerte réussite échec stratégie jalon innovation formation
    budget planning priorité urgence délai tâche projet produit client utilisateur fournisseur partenaire concurrent marché vente livraison facture contrat
    paiement coût bénéfice croissance baisse performance qualité processus étape blocage solution hypothèse preuve kpi données analyse rapport graphique
    organigramme rôle responsable leader recrutement congé bienvenue bravo fête émotion joie tristesse colère peur confiance discussion débat conflit accord
    désaccord négociation collaboration message présentation webinaire brainstorming créativité vision mission valeurs culture diversité inclusion handicap
    famille communauté publicité marque cible persona parcours sécurité recherche partage environnement climat co2 énergie eau recyclage biodiversité santé
    transport maison outil calendrier argent livre jeu musique téléphone ordinateur cloud robot flèche cuisine swot forces faiblesses opportunités menaces
    rétrospective sprint backlog roadmap mvp justice`.split(/\s+/u);
  assert.deepEqual(words.filter(word => !searchIcons(word).icons.length), []);
});

test('les licences des deux jeux accompagnent l’application', () => {
  for (const [file, owner] of [['lucide-react-1.83.0.txt', 'Lucide'], ['tabler-icons-3.52.0.txt', 'Paweł Kuna']]) {
    assert.ok(readFileSync(new URL('../../public/licenses/' + file, import.meta.url), 'utf8').includes(owner), file);
  }
});
