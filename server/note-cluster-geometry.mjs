import { newFrameStyle, newFrameTitleRoom } from './frame-appearance.mjs';
import { boardObjectInput, coordinate, invalid, RequestError } from './validation.mjs';

const frameMargin = 32;
const noteGap = 24;
const frameGap = 64;

export function compareClusterKeys(left, right) {
  return left < right ? -1 : left > right ? 1 : 0;
}

function packGrid(items, gap) {
  const columns = Math.ceil(Math.sqrt(items.length));
  const placements = [];
  let width = 0;
  let y = 0;
  for (let start = 0; start < items.length; start += columns) {
    let x = 0;
    let rowHeight = 0;
    for (let index = start; index < Math.min(start + columns, items.length); index += 1) {
      const item = items[index];
      placements.push({ item, x, y });
      x += item.w + gap;
      rowHeight = Math.max(rowHeight, item.h);
    }
    width = Math.max(width, x - gap);
    y += rowHeight + gap;
  }
  return { width, height: y - gap, placements };
}

function centeredOrigin(grid, groups) {
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (const { members } of groups) for (const note of members) {
    left = Math.min(left, note.x);
    top = Math.min(top, note.y);
    right = Math.max(right, note.x + note.w);
    bottom = Math.max(bottom, note.y + note.h);
  }
  return { x: (left + right - grid.width) / 2, y: (top + bottom - grid.height) / 2 };
}

/** Le titre d’une zone étroite est plus petit, pour rester lisible sur une ligne. */
function titleSize(width) {
  return Math.max(24, Math.min(newFrameStyle.fontSize, Math.floor(width / 10)));
}

function frameForGroup(id, title, x, y, w, h) {
  try {
    // Bounds include the far edges as well as the frame origin and dimensions.
    coordinate(x + w);
    coordinate(y + h);
    return boardObjectInput({ id, type: 'frame', text: title, ...newFrameStyle, fontSize: titleSize(w), x, y, w, h });
  } catch (error) {
    if (!(error instanceof RequestError) || error.code !== 'invalid_request') throw error;
    throw invalid('La disposition dépasse les limites du tableau. Rapprochez ou réduisez la sélection, puis réessayez.');
  }
}

/** Place libre la plus proche, vers le bas ou vers la droite, à l’écart de ce qui est déjà sur le tableau. */
function clearOrigin(origin, { width, height }, obstacles) {
  // Un seul passage, dans l’ordre des bords : la recherche reste courte sur un très grand tableau.
  const slide = (axis, size, room, across, acrossSize, acrossRoom) => {
    const met = obstacles.filter(object => object[across] < origin[across] + acrossRoom + frameGap && object[across] + object[acrossSize] + frameGap > origin[across])
      .sort((left, right) => left[axis] - right[axis]);
    let at = origin[axis];
    for (const object of met) {
      if (object[axis] >= at + room + frameGap) break;
      at = Math.max(at, object[axis] + object[size] + frameGap);
    }
    return { ...origin, [axis]: at };
  };
  const down = slide('y', 'h', height, 'x', 'w', width);
  const right = slide('x', 'w', width, 'y', 'h', height);
  return right.x - origin.x < down.y - origin.y ? right : down;
}

export function placeClusterFrames(groups, frameIdFor, titleFor, obstacles = []) {
  const layouts = groups.map(group => {
    const members = [...group.members].sort((left, right) => left.y - right.y || left.x - right.x || compareClusterKeys(left.id, right.id));
    const grid = packGrid(members, noteGap);
    return { group, w: grid.width + 2 * frameMargin, h: newFrameTitleRoom + grid.height + frameMargin, members: grid.placements };
  });
  const grid = packGrid(layouts, frameGap);
  const origin = clearOrigin(centeredOrigin(grid, groups), grid, obstacles);
  return grid.placements.map(({ item, x, y }) => {
    const { group, w, h, members } = item;
    const frame = frameForGroup(frameIdFor(group), titleFor(group), origin.x + x, origin.y + y, w, h);
    return { group, frame, placements: members.map(({ item: note, x: localX, y: localY }) => ({ note,
      x: frame.x + frameMargin + localX, y: frame.y + newFrameTitleRoom + localY })) };
  });
}
