/**
 * Les mots de passe que l’on essaie en premier : une attaque menée depuis des milliers d’adresses n’a droit qu’à peu d’essais par compte, et ne
 * réussit que sur ceux-là. Refusés en choisissant un mot de passe, jamais en se connectant.
 */
const words = new Set(`password motdepasse passwort contrasena senha parola wachtwoord passe pass secret changeme letmein welcome bienvenue willkommen bienvenido
  bonjour hello login admin administrator administrateur root user test guest master access whatever trustno nothing
  iloveyou jetaime teamo loveyou lovely love amour azerty azertyuiop qwerty qwertyuiop qwertz qwertzuiop asdfghjkl qsdfghjklm zxcvbnm wxcvbn qazwsx zaqwsx
  football soccer baseball basketball hockey superman batman spiderman pokemon naruto starwars minecraft fortnite
  sunshine princess dragon monkey shadow michael jordan jennifer ashley daniel charlie thomas nicolas camille marseille paris london
  soleil doudou loulou chouchou chocolat coucou princesse monamour computer ordinateur internet google facebook whiteboard canevif
  summer winter spring autumn ete hiver printemps automne january december janvier decembre monday lundi freedom flower cookie killer hunter ranger`.split(/\s+/u));
const rows = ['01234567890123456789', 'abcdefghijklmnopqrstuvwxyz', 'azertyuiop', 'qwertyuiop', 'qwertzuiop', 'qsdfghjklm', 'asdfghjkl', 'wxcvbn', 'zxcvbnm',
  '1q2w3e4r5t6y7u8i9o0p', '1a2z3e4r5t6y7u8i9o0p', 'qazwsxedcrfvtgbyhnujm'];
const runs = rows.flatMap(row => [row, [...row].reverse().join('')]);
const signs = new Map([['@', 'a'], ['4', 'a'], ['3', 'e'], ['1', 'i'], ['!', 'i'], ['0', 'o'], ['$', 's'], ['5', 's'], ['7', 't']]);

const plain = text => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
/** Sans les chiffres et les signes ajoutés autour : « Soleil2024! » se devine comme « soleil ». */
const bare = text => text.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, '');
const spelled = text => Array.from(text, sign => signs.get(sign) ?? sign).join('');

/** Le même morceau, de quatre signes au plus, répété jusqu’au bout. */
function repeats(text) {
  for (let size = 1; size <= 4; size += 1) if (text === text.slice(0, size).repeat(Math.ceil(text.length / size)).slice(0, text.length)) return true;
  return false;
}

/** `own` : l’adresse et le nom de la personne. */
export function isEasyPassword(password, own = []) {
  const text = plain(password);
  // Un long mot de passe ne se devine pas par ces listes, et reste le choix de la personne.
  if (text.length > 24) return repeats(text);
  const core = bare(text);
  if (repeats(text) || runs.some(run => run.includes(text) || core.length >= 5 && run.includes(core)) || !/\p{L}/u.test(text) && text.length < 10) return true;
  const candidates = [core, text, bare(spelled(text)), bare(spelled(core))];
  if (candidates.some(candidate => words.has(candidate) || words.has(candidate.replace(/[^\p{L}]/gu, '')))) return true;
  return own.filter(Boolean).flatMap(value => [plain(value), plain(value).split('@')[0], ...plain(value).split('@')[0].split(/[^\p{L}\p{N}]+/u)])
    .some(value => value.length >= 4 && (text === value || core === bare(value)));
}
