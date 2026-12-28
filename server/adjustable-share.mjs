/** Parts réglables par l’exploitation. Une valeur hors bornes arrête le démarrage : elle ne doit pas ouvrir ni fermer sans le dire. */
export function sharedLimit(name, standard, largest, env = process.env) {
  const raw = env[name];
  if (raw === undefined || raw === '') return standard;
  if (!/^[1-9]\d{0,5}$/u.test(raw) || Number(raw) > largest) throw new Error(`${name} doit être un nombre entier, de 1 à ${largest}.`);
  return Number(raw);
}
