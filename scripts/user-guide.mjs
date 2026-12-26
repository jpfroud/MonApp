/**
 * Écrit docs/utilisation.md et docs/user-guide.md depuis l’aide de l’application (src/help/topics.ts) : node scripts/user-guide.mjs [--check]
 * Un essai compare : après une retouche de l’aide ou de sa traduction, relancer cette commande.
 */
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const root = new URL('../', import.meta.url);
const editions = {
  fr: { file: 'docs/utilisation.md', title: 'Utiliser Canevif', other: '[English](user-guide.md)',
    intro: 'Ce guide reprend l’aide intégrée à l’application, ouverte par **Aide** en haut à droite d’un tableau ou à l’adresse `/aide`, avec une recherche en plus.',
    keys: 'Ctrl, ou ⌘ sur un Mac', who: 'Qui peut le faire', see: 'Voir aussi', key: 'Ctrl/⌘' },
  en: { file: 'docs/user-guide.md', title: 'Using Canevif', other: '[Français](utilisation.md)',
    intro: 'This guide is the in-app help, opened with **Help** at the top right of a board or at `/aide`, where it can also be searched.',
    keys: 'Ctrl, or ⌘ on a Mac', who: 'Who can do this', see: 'See also', key: 'Ctrl/⌘' },
};

const slug = title => title.toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, '').trim().replace(/\s/gu, '-');

export async function userGuide(language) {
  const words = editions[language], colon = language === 'en' ? ':' : ' :';
  const texts = await import('../src/i18n/text.ts');
  if (language === 'en') {
    const folder = new URL('src/i18n/en/', root);
    texts.installTexts({ language, locale: 'en-GB', catalogues: readdirSync(folder).filter(name => name.endsWith('.json')).map(name => JSON.parse(readFileSync(new URL(name, folder), 'utf8'))) });
  }
  // Un module garde la langue de son premier chargement : chaque langue charge le sien.
  const { helpSections, helpTopics } = await import(`../src/help/topics.ts?${language}`);
  const titles = new Map(helpTopics.map(({ id, title }) => [id, title]));
  const written = text => text.replaceAll('`Mod`', `\`${words.key}\``);
  const link = id => `[${titles.get(id)}](#${slug(titles.get(id))})`;
  return [`# ${words.title}`, words.other, words.intro, `\`${words.key}\`${colon} ${words.keys}.`,
    ...helpSections.map(({ title, topics }) => `**${title}**${colon} ${topics.map(({ id }) => link(id)).join(' · ')}`),
    ...helpSections.flatMap(({ title, topics }) => [`## ${title}`, ...topics.flatMap(topic => [`### ${topic.title}`, written(topic.summary),
      ...topic.parts.flatMap(part => [`**${part.title}**`, part.lines.map((line, index) => `${part.numbered ? `${index + 1}.` : '-'} ${written(line)}`).join('\n')]),
      ...topic.who ? [`*${words.who}${colon} ${written(topic.who)}*`] : [],
      ...topic.see?.length ? [`${words.see}${colon} ${topic.see.map(link).join(', ')}.`] : []])])].join('\n\n') + '\n';
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  for (const [language, { file }] of Object.entries(editions)) {
    const text = await userGuide(language);
    if (!process.argv.includes('--check')) writeFileSync(new URL(file, root), text);
    else if (readFileSync(new URL(file, root), 'utf8') !== text) { console.error(`${file} n’est plus à jour : node scripts/user-guide.mjs`); process.exitCode = 1; }
  }
}
