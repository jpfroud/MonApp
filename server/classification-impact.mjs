const comparedFields = [
  ['name', 'name'],
  ['description', 'description'],
  ['color', 'color'],
  ['guidelineUrl', 'guide'],
];

function indexLevels(catalog) {
  return new Map((catalog?.labels ?? []).map((label, index) => [
    label.id, { label, rank: index + 1 },
  ]));
}

function descriptor(level) {
  if (!level) return null;
  const { id, name, color, restrictReplication } = level.label;
  return { id, name, color, rank: level.rank, ...(restrictReplication === true && { restrictReplication: true }) };
}

function changesBetween(previous, next) {
  if (!previous) return next.label.restrictReplication === true ? ['added', 'replication'] : ['added'];
  if (!next) return ['removed'];
  const changes = comparedFields.flatMap(([field, name]) => previous.label[field] === next.label[field] ? [] : [name]);
  if (previous.rank !== next.rank) changes.push('rank');
  if ((previous.label.restrictReplication === true) !== (next.label.restrictReplication === true)) changes.push('replication');
  return changes;
}

function usageFor(counts, levelId) {
  const { active = 0, recoverable = 0, spaces = 0, rules = 0 } = counts.get(levelId) ?? {};
  return { active, recoverable, spaces, ...(rules > 0 && { rules }) };
}

function inUse({ active, recoverable, spaces, rules = 0 }) {
  return active > 0 || recoverable > 0 || spaces > 0 || rules > 0;
}

/** `closed` : tableaux que la personne n’ouvre pas. `unprotected` : la publication ôterait le dernier niveau qui interdit la copie. */
export function classificationImpact({ version, publishedVersion, published, draft }, counts, { closed = 0, unprotected = false } = {}) {
  const impact = { ...(closed && { closed }), ...(unprotected && { unprotected }), version, publishedVersion, hasDraft: draft !== null, defaultChange: null, rows: [], blocked: false };
  if (draft === null) return impact;

  const publishedLevels = indexLevels(published);
  const draftedLevels = indexLevels(draft);
  const previousDefault = published?.defaultId ?? null;
  if (previousDefault !== draft.defaultId) {
    impact.defaultChange = { previous: descriptor(publishedLevels.get(previousDefault)), next: descriptor(draftedLevels.get(draft.defaultId)) };
  }

  for (const id of new Set([...draftedLevels.keys(), ...publishedLevels.keys()])) {
    const previous = publishedLevels.get(id);
    const next = draftedLevels.get(id);
    const changes = changesBetween(previous, next);
    if (!changes.length) continue;
    const usage = usageFor(counts, id);
    impact.rows.push({
      id, previous: descriptor(previous), next: descriptor(next), changes, counts: usage,
      blocked: (!previous || !next) && inUse(usage),
    });
  }

  if (!impact.rows.length && !impact.defaultChange) return impact;
  for (const id of [...counts.keys()].sort()) {
    if (publishedLevels.has(id) || draftedLevels.has(id)) continue;
    const usage = usageFor(counts, id);
    if (inUse(usage)) impact.rows.push({ id, previous: null, next: null, changes: ['orphaned'], counts: usage, blocked: true });
  }
  impact.blocked = unprotected || impact.rows.some(row => row.blocked);
  return impact;
}
