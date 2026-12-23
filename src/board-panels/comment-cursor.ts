/** Une bulle comme celle des pastilles : sa pointe, en bas à gauche, désigne l’endroit du commentaire. */
const drawing = '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32" stroke="#2f66e8" stroke-width="2.4">'
  + '<path d="M4 28V15.5A12.5 12.5 0 1 1 16.5 28Z" fill="#fff" stroke-linejoin="round"/>'
  + '<path d="M16.5 10.5v10m-5-5h10" stroke-linecap="round"/></svg>';

export const commentCursor = `url("data:image/svg+xml,${encodeURIComponent(drawing)}") 3 29, crosshair`;
