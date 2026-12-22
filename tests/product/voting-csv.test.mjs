import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';

const source = new URL('../../src/facilitation/voting-text.ts', import.meta.url).href;
registerHooks({
  resolve(specifier, context, nextResolve) {
    return nextResolve(specifier === '../table' && context.parentURL === source ? '../table.ts' : specifier, context);
  },
});
const { votingCsv } = await import('../../src/facilitation/voting-text.ts');

test('the exported ranking shares ties, neutralizes formulas and names nobody', () => {
  const entry = (label, count, voters, kind = 'sticky') => ({ objectId: `objet-${label}`, label, count, voters, kind });
  const csv = votingCsv({ entries: [entry('=HYPERLINK("https://example.test")', 4, 3), entry('Idée "B"', 2, 2, 'shape'), entry('C', 2, 1), entry('D', 1, 1)],
    voterIds: ['compte-secret'], openedAt: 1 });
  assert.equal(csv, ['\uFEFF"Rang","Votes","Votants","Texte","Type"', '"1","4","3","\'=HYPERLINK(""https://example.test"")","Post-it"',
    '"2","2","2","Idée ""B""","Forme"', '"2","2","1","C","Post-it"', '"4","1","1","D","Post-it"', ''].join('\r\n'));
});
