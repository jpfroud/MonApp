/** Parts réglables par l’exploitation. Une valeur hors bornes arrête le démarrage : elle ne doit pas ouvrir ni fermer sans le dire. */
export function sharedLimit(name, standard, largest, env = process.env) {
  const raw = env[name];
  if (raw === undefined || raw === '') return standard;
  if (!/^[1-9]\d{0,5}$/u.test(raw) || Number(raw) > largest) throw new Error(`${name} must be a whole number, from 1 to ${largest}.`);
  return Number(raw);
}
