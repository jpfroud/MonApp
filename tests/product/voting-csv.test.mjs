import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';

const source = new URL('../../src/facilitation/voting-text.ts', import.meta.url).href;
registerHooks({
  resolve(specifier, context, nextResolve) {
    return nextResolve(specifier === '../table' && context.parentURL === source ? '../table.ts' : specifier, context);
  },
});
const { fewVoters, votingCsv } = await import('../../src/facilitation/voting-text.ts');

test('the exported ranking shares ties, neutralizes formulas and names nobody', () => {
  const entry = (label, count, voters, kind = 'sticky') => ({ objectId: `objet-${label}`, label, count, voters, kind });
  const csv = votingCsv({ entries: [entry('=HYPERLINK("https://example.test")', 4, 3), entry('Idée "B"', 2, 2, 'shape'), entry('C', 2, 1), entry('D', 1, 1)],
    voterIds: ['compte-secret'], openedAt: 1 });
  assert.equal(csv, ['\uFEFF"Rang","Votes","Votants","Texte","Type"', '"1","4","3","\'=HYPERLINK(""https://example.test"")","Post-it"',
    '"2","2","2","Idée ""B""","Forme"', '"2","2","1","C","Post-it"', '"4","1","1","D","Post-it"', ''].join('\r\n'));
});

test('a single voter is exported like any other result, and the warning stops at three voters', () => {
  assert.equal(votingCsv({ entries: [{ objectId: 'a', label: 'Seule idée', count: 2, voters: 1, kind: 'sticky' }] }),
    '\uFEFF"Rang","Votes","Votants","Texte","Type"\r\n"1","2","1","Seule idée","Post-it"\r\n');
  const cut = votingCsv({ entries: [{ objectId: 'a', label: 'Première', count: 2, voters: 1, kind: 'sticky' }], omitted: 30 });
  assert.match(cut, /"Les 100 premiers objets sont classés ; 30 autres ont reçu des votes\."/u, 'un classement coupé le dit dans le fichier');
  assert.deepEqual([0, 1, 2, 3, 120].map(fewVoters), [true, true, true, false, false]);
});
