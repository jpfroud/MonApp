export function visioExportSelection(createId = kind => 'source-private-' + kind) {
  const from = { id: createId('from'), type: 'rect', x: -180, y: -35, w: 120, h: 70,
    text: 'Choisir "ici" 🚀\n<b>décider</b> & garder &#34;', fill: '#79dec740', stroke: '#168170', strokeWidth: 3,
    linkUrl: 'https://excluded.invalid/source-link' };
  const to = { id: createId('to'), type: 'rect', shape: 'diamond', x: 80, y: -35, w: 120, h: 70, text: 'Prêt' };
  const other = { id: createId('ellipse'), type: 'ellipse', x: 80, y: -155, w: 120, h: 65, text: 'Relire' };
  const link = { id: createId('edge'), type: 'connector', fromId: from.id, toId: to.id, x: -120, y: 0, w: 260, h: 0,
    layer: -1, lineAnchors: 'outline', text: 'Consulter <projet> & valider' };
  const excluded = { id: createId('unselected'), type: 'sticky', x: 10, y: 190, w: 100, h: 65, text: 'Hors sélection privée' };
  return [from, to, other, link, excluded];
}
