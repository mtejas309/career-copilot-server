const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');

module.exports = async function exercise({ ai, owner, other, base }) {
  async function request(method, path, status, body, user = owner) {
    const res = await fetch(base.replace('/documents', '') + path, { method, headers: {
      Authorization: 'Bearer ' + jwt.sign({ userId: user.id }, process.env.JWT_SECRET),
      'Content-Type': 'application/json',
    }, body: JSON.stringify(body) });
    assert.equal(res.status, status, method + ' ' + path + ' got ' + res.status);
    return res.json();
  }
  const root = '/career/';
  const app = { company: 'Example', role: 'Developer' };
  await request('POST', root + 'applications', 400, { ...app, userId: other.id });
  await request('POST', root + 'applications', 400, { ...app, url: 'javascript:evil' });
  const job = await request('POST', root + 'applications', 201, app);
  const path = root + 'applications/' + job.id;
  await request('PATCH', path, 404, { stage: 'Offer' }, other);
  await request('PATCH', path, 400, { stage: 'Unknown' });
  await request('PATCH', path, 200, { stage: 'Applied' });
  const report = await request('POST', root + 'matches', 201,
    { title: 'Test', description: 'Python and SQL', resume: 'Skills SQL' });
  assert.equal(report.report.coverage, 50);
  const old = { status: ai.status, generateText: ai.generateText };
  const day = new Date().toISOString().slice(0, 10);
  const summary = { overallScore: 82, grade: 'Good', strongAreas: [], weakAreas: [],
    topRecommendations: ['Study'], readyToInterview: true, summary: 'Good' };
  const responses = [{ date: day, totalHours: 1, greeting: 'Hello', focusGoal: 'SQL',
    tip: 'Read', estimatedProgress: '10%', blocks: [{ time: '09:00', topic: 'SQL',
      goal: 'Join', resource: 'Docs', type: 'learn' }] }, summary, summary];
  ai.status = () => ({ chatEnabled: true });
  ai.generateText = async () => ({ text: JSON.stringify(responses.shift()) });
  const plan = await request('POST', root + 'plans', 200, { day });
  assert.equal((await request('POST', root + 'plans', 200, { day })).id, plan.id);
  const patch = root + 'plans/' + plan.id;
  await request('PATCH', patch, 404, { completed: [0] }, other);
  await request('PATCH', patch, 400, { completed: [1] });
  await request('PATCH', patch, 200, { completed: [0], reminder: '09:00' });
  const answers = { questions: ['What?'], answers: ['SQL'] };
  for (const save of [false, true]) await request('POST', '/agents/interview/summary', 200, { ...answers, save });
  Object.assign(ai, old);
  const stats = await request('GET', root + 'analytics', 200);
  assert.equal(stats.interviews, 1);
  assert.equal(stats.averageScore, 82);
  assert.equal(stats.stages.Applied, 1);
  assert.equal(stats.goals, 1);
  if (process.argv.includes('--browser')) {
    await require('./localCareerBrowser')(base, owner);
    const matches = await request('GET', root + 'matches', 200);
    assert.equal(matches.length, 2);
    await request('DELETE', root + 'matches/' + matches[0].id, 200);
  }
  for (const name of ['applications','matches','plans','interviews']) {
    const url = root + name;
    const rows = await request('GET', url, 200);
    assert.equal(rows.length, 1);
    assert.deepEqual(await request('GET', url, 200, undefined, other), []);
    await request('DELETE', url + '/' + rows[0].id, 404, undefined, other);
    await request('DELETE', url + '/' + rows[0].id, 200);
  }
  console.log('Career HTTP lifecycle and ownership passed');
};
