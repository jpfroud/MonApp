import assert from 'node:assert/strict';

const periodMs = 100;
const maxInFlight = 2;
const minimumReadRatio = 0.95;
const queries = ['note', 'reference commune', 'note', 'canevifintrouvable'];

async function readSearch(url, actor, query) {
  const response = await fetch(`${url}/api/search`, {
    method: 'POST',
    headers: { Cookie: actor.cookie, Origin: url, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query }),
    redirect: 'error',
    signal: AbortSignal.timeout(2000),
  });
  assert.equal(response.status, 200, 'La recherche doit répondre avec succès.');
  const { results } = await response.json();
  return results;
}

export function createSearchExercise({ actors, boardId, objectIds, read = readSearch }) {
  const objectPositions = new Map(objectIds.map((id, index) => [id, index + 1]));
  const versions = new Map();
  const inFlight = new Set();
  const times = [];
  const reads = {
    ratePerSecond: 1000 / periodMs, maxInFlight, peakInFlight: 0,
    scheduled: 0, sent: 0, skipped: 0, completed: 0, errors: 0, accentInsensitiveHits: 0,
  };
  const edits = { scheduled: 0, sent: 0, acknowledged: 0 };

  async function search(url, actor, query) {
    const results = await read(url, actor, query);
    assert.ok(Array.isArray(results) && results.length <= 30 && results.every(result => (
      result?.kind === 'object' && result.boardId === boardId && objectPositions.has(result.sourceId)
      && typeof result.boardName === 'string' && typeof result.excerpt === 'string'
    )), 'Chaque résultat doit correspondre à une note du tableau partagé.');
    return results;
  }

  return {
    addText(op, order, editor) {
      if ((Math.floor(order / actors.length) + editor) % 5 !== 0) return false;
      op.patch.text = `Référence commune m${String(order).padStart(9, '0')}fin`;
      edits.scheduled += 1;
      return true;
    },
    markSent() { edits.sent += 1; },
    acknowledge({ revision, op }) {
      const text = op.patch.text;
      if (typeof text !== 'string') return;
      edits.acknowledged += 1;
      const entry = { revision, text };
      const known = versions.get(op.objectId);
      if (!known || revision > known.current.revision) {
        versions.set(op.objectId, { current: entry, previous: known?.current });
      } else if (revision < known.current.revision && (!known.previous || revision > known.previous.revision)) {
        known.previous = entry;
      }
    },
    scheduleRead(url, elapsedMs) {
      const due = Math.floor(elapsedMs / periodMs);
      if (due <= reads.scheduled) return;
      reads.skipped += due - reads.scheduled - 1;
      reads.scheduled = due;
      if (inFlight.size >= maxInFlight) {
        reads.skipped += 1;
        return;
      }
      const actor = actors[(due - 1) % actors.length];
      const query = queries[(due - 1 + Math.floor((due - 1) / actors.length)) % queries.length];
      const started = performance.now();
      reads.sent += 1;
      const task = search(url, actor, query).then(results => {
        if (query === 'canevifintrouvable') assert.equal(results.length, 0);
        if (query === 'reference commune' && results.some(result => result.excerpt.startsWith('Référence commune '))) {
          reads.accentInsensitiveHits += 1;
        }
        times.push(performance.now() - started);
      }).catch(() => { reads.errors += 1; }).finally(() => {
        reads.completed += 1;
        inFlight.delete(task);
      });
      inFlight.add(task);
      reads.peakInFlight = Math.max(reads.peakInFlight, inFlight.size);
    },
    async drain() { await Promise.all(inFlight); },
    async verify(url, objects) {
      const current = [];
      const replaced = [];
      const indexed = new Map(objects.map(object => [object.id, object.text]));
      let snapshotMismatches = 0;
      for (const objectId of objectIds) {
        const known = versions.get(objectId);
        if (!known) continue;
        const { text } = known.current;
        if (indexed.get(objectId) !== text) snapshotMismatches += 1;
        if (current.length < 4) current.push({ query: text.split(' ').at(-1), objectId, text });
        if (replaced.length < 2 && known.previous) replaced.push(known.previous.text.split(' ').at(-1));
      }
      for (const { objectId } of current.slice(0, 4 - replaced.length)) {
        replaced.push(`${objectPositions.get(objectId)} note`);
      }
      const witness = { current: current.length, replaced: replaced.length, currentMatches: 0, replacedAbsent: 0, errors: 0, snapshotMismatches };
      for (const [index, { query, objectId, text }] of [...current, ...replaced.map(query => ({ query }))].entries()) {
        try {
          const results = await search(url, actors[(index + 1) % actors.length], query);
          if (objectId) {
            if (results.length === 1 && results[0].sourceId === objectId && results[0].excerpt === text) witness.currentMatches += 1;
          } else if (results.length === 0) {
            witness.replacedAbsent += 1;
          }
        } catch {
          witness.errors += 1;
        }
      }
      return witness;
    },
    report(percentile, beforeRestart, afterRestart) {
      return {
        edits: { ...edits, objectsUpdated: versions.size },
        reads: {
          ...reads,
          p50Ms: percentile(times, 0.5), p95Ms: percentile(times, 0.95), p99Ms: percentile(times, 0.99),
        },
        witnesses: { beforeRestart, afterRestart },
      };
    },
    assertComplete(durationMs, beforeRestart, afterRestart) {
      assert.ok(edits.scheduled > 0 && edits.acknowledged >= edits.scheduled * 0.999 && edits.sent === edits.acknowledged,
        'Les éditions texte doivent respecter le seuil d’admission et chaque envoi doit être acquitté.');
      assert.equal(reads.scheduled, Math.floor(durationMs / periodMs));
      assert.equal(reads.sent + reads.skipped, reads.scheduled);
      assert.equal(reads.completed, reads.sent);
      assert.equal(reads.errors, 0, 'Chaque recherche émise doit se terminer sans erreur.');
      assert.ok(reads.sent >= reads.scheduled * minimumReadRatio, 'Au moins 95 % des créneaux de recherche doivent être utilisés.');
      assert.ok(reads.accentInsensitiveHits > 0, 'La recherche sans accent doit retrouver une édition sous charge.');
      for (const witness of [beforeRestart, afterRestart]) {
        assert.equal(witness.errors + witness.snapshotMismatches, 0, 'Les textes acquittés et les recherches de vérification doivent être disponibles.');
        assert.ok(witness.current > 0 && witness.currentMatches === witness.current && witness.replaced > 0 && witness.replacedAbsent === witness.replaced,
          'La recherche doit retrouver chaque texte témoin et écarter les textes remplacés.');
      }
    },
  };
}
