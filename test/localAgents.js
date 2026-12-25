const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const { setTimeout: delay } = require('node:timers/promises');

module.exports = async function exercise({ ai, owner, other, base }) {
  const url = base.replace('/documents', '/agents/runs');
  async function request(path, status, body, user = owner) {
    const headers = { 'Content-Type': 'application/json',
      Authorization: 'Bearer ' + jwt.sign({ userId: user.id }, process.env.JWT_SECRET) };
    const res = await fetch(url + path, { method: body ? 'POST' : 'GET', headers, body: body ? JSON.stringify(body) : undefined });
    assert.equal(res.status, status, path);
    return res.json();
  }
  async function poll(path, status) {
    for (let i = 0; i < 100; i++) {
      await delay(30);
      const row = await request(path, 200);
      if (row.status !== 'running') {
        assert.equal(row.status, status);
        return row;
      }
    }
    assert.fail('workflow timed out');
  }
  const body = { message: 'Study SQL', useDocuments: true };
  await request('', 503, body);
  const { status, generateGrounded } = ai;
  ai.status = () => ({ chatEnabled: true, embeddingsEnabled: true });
  const prompts = [];
  const answers = [
    { readinessScore: 65, verdict: 'Almost Ready', currentSkills: ['SQL'], missingSkills: ['Joins'],
      completedGoals: 0, pendingGoals: 1, progressPercentage: 0, canApplyFor: [],
      readyIn: 'one week', topActions: ['study'], summary: 'practice joins' },
    { invalid: true },
    { priorities: [{ skill: 'Joins', reason: 'SQL roles', exercise: 'Join two tables' }] },
    { date: 'today', totalHours: 1, greeting: 'Hi', focusGoal: 'Outer joins', tip: 'Practice',
      estimatedProgress: '10%', blocks: [{ time: '9am', topic: 'SQL', goal: 'Join', resource: 'Docs', type: 'learn' }] },
  ];
  ai.generateGrounded = async (_, prompt) => {
    prompts.push(prompt);
    return { provider: 'fixture', text: JSON.stringify(answers.shift()) };
  };
  const { id } = await request('', 202, body);
  const path = '/' + id;
  await poll(path, 'failed');
  await request(path, 404, null, other);
  await request(path + '/retry', 404, {}, other);
  assert.deepEqual(await request('', 200, null, other), []);
  await request(path + '/retry', 202, {});
  const row = await poll(path, 'completed');
  assert.deepEqual(row.steps.map(s => s.step), ['readiness', 'skills', 'skills', 'daily']);
  assert.match(prompts[0], /Practice SQL/);
  assert.match(prompts[2], /practice joins/);
  assert.match(prompts[3], /Join two tables/);
  await request(path + '/retry', 409, {});
  const follow = { parentId: id, message: 'am I ready' };
  await request('', 404, follow, other);
  const child = await request('', 202, follow);
  const next = '/' + child.id;
  await poll(next, 'failed');
  assert.match(prompts[4], /Outer joins/);
  for (let i = 0; i < 2; i++) {
    await request(next + '/retry', 202, {});
    await poll(next, 'failed');
  }
  await request(next + '/retry', 409, {});
  const db = require('../src/lib/prisma');
  const stalled = await db.agentRun.create({ data: {
    userId: owner.id, status: 'running', request: { message: 'readiness' },
    plan: ['readiness'], steps: [], updatedAt: new Date(Date.now() - 310000),
  } });
  const stalledPath = '/' + stalled.id;
  answers.push(row.steps[0].output);
  await request(stalledPath + '/retry', 202, {});
  assert.equal((await poll(stalledPath, 'completed')).attempt, 2);
  Object.assign(ai, { status, generateGrounded });
  console.log('Agent checkpoints, retrieval, memory, isolation and retry limits passed');
};
