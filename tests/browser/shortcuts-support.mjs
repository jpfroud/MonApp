/** Volet des raccourcis, à côté du tableau. */
export const shortcutsPanel = view => view.getByRole('complementary', { name: 'Raccourcis clavier', exact: true });

export const shortcutSearch = view => shortcutsPanel(view).getByRole('searchbox', { name: 'Rechercher un raccourci', exact: true });

/** Touches annoncées pour une action, retrouvées avec la recherche du volet déjà ouvert. Sert aussi à prouver une absence. */
export async function announcedKeys(view, action) {
  await shortcutSearch(view).fill(action);
  return shortcutsPanel(view).locator('dl > div').filter({ has: view.getByText(action, { exact: true }) }).getByRole('definition');
}
