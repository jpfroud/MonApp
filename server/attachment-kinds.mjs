import { phrase } from './phrase.mjs';

/**
 * Fichiers admis sur un tableau, communs au serveur et à la page : l’extension donne le type, que le serveur vérifie ensuite
 * dans le contenu (`attachment-signatures.mjs`).
 */
const ooxml = 'application/vnd.openxmlformats-officedocument.';
const odf = 'application/vnd.oasis.opendocument.';

/** extension → [type enregistré, famille, nom montré] */
const formats = new Map([
  ['pdf', ['application/pdf', 'pdf', 'PDF']],
  ['png', ['image/png', 'image', 'Image PNG']],
  ['jpg', ['image/jpeg', 'image', 'Image JPEG']], ['jpeg', ['image/jpeg', 'image', 'Image JPEG']],
  ['webp', ['image/webp', 'image', 'Image WebP']],
  ['docx', [`${ooxml}wordprocessingml.document`, 'word', 'Word']],
  ['xlsx', [`${ooxml}spreadsheetml.sheet`, 'sheet', 'Excel']],
  ['pptx', [`${ooxml}presentationml.presentation`, 'slides', 'PowerPoint']],
  ['odt', [`${odf}text`, 'word', 'Texte OpenDocument']],
  ['ods', [`${odf}spreadsheet`, 'sheet', 'Classeur OpenDocument']],
  ['odp', [`${odf}presentation`, 'slides', 'Présentation OpenDocument']],
  ['txt', ['text/plain', 'text', 'Texte']],
  ['csv', ['text/csv', 'sheet', 'CSV']],
  ['md', ['text/markdown', 'text', 'Markdown']], ['markdown', ['text/markdown', 'text', 'Markdown']],
  ['zip', ['application/zip', 'archive', 'Archive ZIP']],
  ['mp3', ['audio/mpeg', 'audio', 'Son MP3']], ['wav', ['audio/wav', 'audio', 'Son WAV']], ['m4a', ['audio/mp4', 'audio', 'Son M4A']],
  ['mp4', ['video/mp4', 'video', 'Vidéo MP4']], ['webm', ['video/webm', 'video', 'Vidéo WebM']],
]);

/** Familles de fichiers, dans l’ordre où on les propose. */
export const attachmentKinds = Object.freeze([...new Set([...formats.values()].map(([, kind]) => kind))]);

const oldOffice = new Map([['doc', 'docx'], ['xls', 'xlsx'], ['ppt', 'pptx']]);
const macroOffice = new Set(['docm', 'dotm', 'xlsm', 'xltm', 'xlsb', 'xlam', 'pptm', 'potm', 'ppsm', 'ppam', 'sldm']);
export const attachmentNameLimit = 160;
const nameBytes = 255;

export const attachmentExtension = name => name.includes('.') ? name.slice(name.lastIndexOf('.') + 1).toLowerCase() : '';

export const attachmentAccept = [...formats.keys()].map(extension => `.${extension}`).join(',');

export function attachmentFormat(name) {
  const format = formats.get(attachmentExtension(name));
  return format && { mediaType: format[0], kind: format[1], label: format[2] };
}

/** Le type enregistré prime : le texte d’une tuile peut avoir perdu son extension. */
export function attachmentFormatOf(mediaType) {
  for (const [type, kind, label] of formats.values()) if (type === mediaType) return { mediaType: type, kind, label };
  return undefined;
}

/** Pourquoi ce nom est refusé, ou rien. */
export function refusedAttachmentName(name) {
  const extension = attachmentExtension(name);
  if (formats.has(extension)) return undefined;
  if (oldOffice.has(extension)) return phrase('L’ancien format .{extension} peut cacher des macros. Enregistrez le document en .{current}, puis ajoutez-le.', { extension, current: oldOffice.get(extension) });
  if (macroOffice.has(extension)) return phrase('Les documents avec macros sont refusés. Enregistrez une copie sans macros, puis ajoutez-la.');
  return phrase('Ce type de fichier est refusé. Choisissez un fichier PDF, Word, Excel, PowerPoint, OpenDocument, texte, CSV, Markdown, ZIP, image, son (MP3, WAV, M4A) ou vidéo (MP4, WebM).');
}

const utf8Length = text => new TextEncoder().encode(text).length;

/** Nom que le serveur accepte, au plus près de celui du poste : signes interdits remplacés, nom raccourci, extension gardée. */
export function tidyAttachmentName(input) {
  const clean = input.toWellFormed().normalize('NFC').replace(/[\p{Cc}\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu, '')
    .replace(/[<>:"/\\|?*]/gu, '-').trim();
  const dot = clean.lastIndexOf('.');
  const extension = dot < 0 ? '' : clean.slice(dot);
  let base = Array.from((dot < 0 ? clean : clean.slice(0, dot)).trim());
  if (!base.length || base[0] === '.' || /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])\s*(?:\.|$)/iu.test(base.join(''))) base = ['_', ...base];
  while (base.length > 1 && (base.join('').length + extension.length > attachmentNameLimit || utf8Length(base.join('') + extension) > nameBytes)) base.pop();
  return `${base.join('').trimEnd()}${extension}`;
}
