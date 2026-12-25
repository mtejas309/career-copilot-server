const test = require('node:test');
const assert = require('node:assert/strict');
const workflow = require('../src/agents/workflows');
const ai = require('../src/lib/modelRouter');

test('intent routing is bounded and explicit tasks override inferred plans', () => {
  for (const [message, target] of Object.entries({
    'find jobs': 'jobs', 'study SQL': 'daily', 'mock interview': 'interview',
    'skill gaps': 'skills', 'am I ready': 'readiness', 'resume': 'resume', 'career': 'career',
  })) {
    const plan = workflow.select(workflow.input.parse({ message }));
    assert.equal(plan.at(-1), target);
    assert.equal(new Set(plan).size, plan.length);
    assert.ok(plan.length <= 3);
  }
  assert.deepEqual(workflow.select({ task: 'career', message: 'study' }), ['career']);
  for (const extra of [{ userId: 2 }, { task: 'admin' }, { parentId: -1 }, { message: ' ' }]) {
    assert.equal(workflow.input.safeParse({ message: 'test', ...extra }).success, false);
  }
});

test('job search uses career handoff and encodes parameters on a fixed origin', async t => {
  const state = { previous: { career: { targetRole: 'DBA' } } };
  t.mock.method(ai, 'generateGrounded', async (_, prompt) => {
    assert.match(prompt, /DBA/);
    return { text: JSON.stringify({ keywords: 'DBA&x=1', location: 'Remote' }) };
  });
  const { output } = await workflow.execute('jobs', {}, state);
  const link = new URL(output.searchUrl);
  assert.equal(link.origin, 'https://www.linkedin.com');
  assert.equal(link.searchParams.get('keywords'), 'DBA&x=1');
  assert.equal(link.searchParams.has('x'), false);
  await assert.rejects(workflow.execute('skills', {}, state));
});
