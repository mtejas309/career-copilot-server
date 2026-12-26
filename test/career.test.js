const test = require('node:test');
const assert = require('node:assert/strict');
const { match, search } = require('../src/services/career');

test('heuristic separates exact skill phrases and deduplicates without counting JavaScript as Java', () => {
  const result = match('Skills JavaScript C++', 'Java, C++', ['c++']);
  assert.deepEqual(result.missing, ['Java']);
  assert.equal(result.coverage, 50);
  assert.equal(result.score, 40);
  assert.throws(() => match('SQL', 'unknown'), { status: 400 });
});

test('job filters, partial outages and complete outage', async () => {
  const result = await search('Engineer', 'india', async board => {
    if (board === 'stripe') throw Error();
    return [{ role: 'Engineer', company: board, location: 'India' }, { role: 'Engineer', company: board, location: 'London' }];
  });
  assert.equal(result.jobs.length, 2);
  assert.deepEqual(result.unavailable, ['Stripe']);
  await assert.rejects(search('Engineer', '', async () => { throw Error(); }), { status: 503 });
});
