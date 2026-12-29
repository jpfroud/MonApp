import { t } from '../i18n/text.ts';
/** Lit le dossier écrit par `tools/mural-export`. Tout y est relu : ce dossier est un fichier comme un autre, modifiable par n’importe qui. */
export type MuralEntry = {
  id: string; directory: string; title: string; updatedOn?: string | number; archived: boolean;
  /** Salon de Mural : clé stable et nom à recréer. */
  room: { key: string; name: string };
};
export type MuralFolder = { entries: MuralEntry[]; failed: number; absent: number; unreachable: number; files: ReadonlyMap<string, File> };
export type MuralContent = Record<string, unknown> & { images: Record<string, unknown>; widgets: unknown[] };

const indexLimit = 32 * 1024 * 1024;
const contentLimit = 64 * 1024 * 1024;
export const folderBoardLimit = 2000;
const unreadable = t('Ce dossier ne vient pas de l’outil d’extraction. Choisissez celui qui contient « export.json ».');
const isRecord = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);
const list = (value: unknown) => Array.isArray(value) ? value.filter(isRecord) : [];
const label = (value: unknown, fallback: string) => (typeof value === 'string' ? value.replace(/[\p{Cc}\p{Zl}\p{Zp}\u202a-\u202e\u2066-\u2069]/gu, ' ').replace(/\s+/gu, ' ').trim().slice(0, 100).replace(/\p{Cs}/gu, '') : '') || fallback;

async function readJson(file: File, limit: number, format: string, refusal = unreadable) {
  if (file.size > limit) throw new Error(t('Un fichier du dossier est trop volumineux pour être lu.'));
  let value: unknown;
  try { value = JSON.parse(await file.text()); } catch { value = null; }
  if (!isRecord(value) || value.format !== format || value.version !== 1) throw new Error(refusal);
  return value;
}

export async function readMuralFolder(files: Iterable<File>): Promise<MuralFolder> {
  const paths = new Map([...files].map(file => [file.webkitRelativePath || file.name, file]));
  const index = [...paths.keys()].filter(path => /(?:^|\/)export\.json$/u.test(path)).sort((left, right) => left.length - right.length)[0];
  if (index === undefined) throw new Error(unreadable);
  const root = index.slice(0, -'export.json'.length);
  const inside = new Map([...paths].flatMap(([path, file]) => path.startsWith(root) ? [[path.slice(root.length), file] as const] : []));
  const content = await readJson(paths.get(index)!, indexLimit, 'canevif-mural-export');

  const workspaces = new Map(list(content.workspaces).map(({ id, name }) => [id, label(name, t('Espace'))]));
  const rooms = new Map(list(content.rooms).map(room => [`${room.workspaceId}\n${room.id}`, label(room.name, t('Salon'))]));
  // Deux salons du même nom dans deux espaces de Mural restent distincts.
  const roomNames = new Map<string, number>();
  for (const name of rooms.values()) roomNames.set(name, (roomNames.get(name) ?? 0) + 1);

  const folder: MuralFolder = { entries: [], failed: 0, absent: 0, unreachable: list(content.unreachable).length, files: inside };
  const seen = new Set<string>();
  for (const mural of list(content.murals)) {
    const { id, directory, updatedOn, state } = mural;
    if (state === 'absent') { folder.absent += 1; continue; }
    if (typeof id !== 'string' || !id || id.length > 300 || seen.has(id) || typeof directory !== 'string' || !/^[\da-f]{32}$/u.test(directory)
      || state !== 'saved' || !inside.has(`murals/${directory}/mural.json`)) { folder.failed += 1; continue; }
    seen.add(id);
    const key = `${mural.workspaceId}\n${mural.roomId}`;
    const name = rooms.get(key) ?? t('Sans salon connu');
    folder.entries.push({ id, directory, title: label(mural.title, t('Tableau sans titre')), archived: mural.status === 'archived',
      ...((typeof updatedOn === 'number' && Number.isFinite(updatedOn) || typeof updatedOn === 'string' && updatedOn.length <= 100) && { updatedOn: updatedOn as string | number }),
      room: { key, name: (roomNames.get(name) ?? 0) > 1 ? `${name} (${workspaces.get(mural.workspaceId) ?? 'Mural'})` : name } });
  }
  if (folder.entries.length > folderBoardLimit) throw new Error(t('Ce dossier contient plus de {folderBoardLimit} tableaux. Relancez l’outil avec --espace pour en faire plusieurs.', { folderBoardLimit }));
  return folder;
}

export async function readMural(folder: MuralFolder, entry: MuralEntry): Promise<MuralContent> {
  const content = await readJson(folder.files.get(`murals/${entry.directory}/mural.json`)!, contentLimit, 'canevif-mural',
    t('Le fichier de ce tableau est abîmé ou incomplet. Relancez l’outil d’extraction pour le reprendre.'));
  if (!isRecord(content.mural) || content.mural.id !== entry.id) throw new Error(t('Le contenu du tableau ne correspond pas à la liste du dossier.'));
  return { ...content, images: isRecord(content.images) ? content.images : {}, widgets: Array.isArray(content.widgets) ? content.widgets : [] };
}

/** Le fichier d’une image : un nom inattendu ne désigne rien. */
export function muralImage(folder: MuralFolder, entry: MuralEntry, name: unknown) {
  return typeof name === 'string' && /^[\da-f]{32}\.(?:png|jpg|gif|webp|avif)$/u.test(name) ? folder.files.get(`murals/${entry.directory}/images/${name}`) : undefined;
}

/** Adresses des propriétaires, selon Mural. */
export function ownerEmails(content: MuralContent) {
  const emails = list(content.users).flatMap(({ email, permissions }) =>
    typeof email === 'string' && email.length <= 254 && isRecord(permissions) && permissions.owner === true ? [email.trim().toLowerCase()] : []);
  return [...new Set(emails)].slice(0, 10);
}
