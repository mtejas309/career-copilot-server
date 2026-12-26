const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');

// Isolate this test file's model transport and Prisma reads before importing agents.
process.env.AI_PROVIDERS = 'groq';
process.env.GROQ_API_KEY = randomUUID();
const id = require.resolve('../src/lib/prisma');
const empty = { findFirst: async () => null, findUnique: async () => null };
require.cache[id] = { id, filename: id, loaded: true, exports: {
  profile: empty, resume: empty, roadmap: empty, chatMessage: { findMany: async () => [] },
} };

test('all specialized agents and core generators use the same non-Gemini transport', async t => {
  let expected;
  let count = 0;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, 'https://api.groq.com/openai/v1/chat/completions');
    const prompt = JSON.parse(options.body).messages.at(-1).content;
    assert.match(prompt, /JSON/);
    assert.doesNotMatch(prompt, /undefined/);
    count++;
    return Response.json({ choices: [{ message: { content: JSON.stringify(expected) } }] });
  });

  const interview = require('../mcp/agents/mockInterviewAgent');
  const { dailyStudyPlanAgent } = require('../mcp/agents/dailyStudyPlanAgent');
  const { careerPathAgent } = require('../mcp/agents/careerPathAgent');
  const { jobReadinessAgent } = require('../mcp/agents/jobReadinessAgent');
  const { analyzeResume, generateRoadmap } = require('../src/lib/ai');
  const job = { title: 'Engineer', salaryRange: 'varies', matchPercentage: 60 };
  const later = [{ ...job, whatToComplete: ['HTTP'] }];
  expected = { now: [{ ...job, requiredSkills: [], userHas: [], userMissing: [] }],
    inFourWeeks: later, inThreeMonths: later, currentLevel: 'Junior', targetRole: 'Developer',
    salaryGrowth: 'varies', advice: 'Practice' };
  assert.deepEqual(await careerPathAgent(1), expected);
  expected = { date: '2026-12-25', totalHours: 1, greeting: 'Hi', blocks: [
    { time: '0-1', topic: 'HTTP', goal: 'Build', resource: 'Docs', type: 'learn' }],
    focusGoal: 'Build', tip: 'Practice', estimatedProgress: '10%' };
  assert.deepEqual(await dailyStudyPlanAgent(1), expected);
  expected = { readinessScore: 60, verdict: 'Almost Ready', currentSkills: [], missingSkills: [],
    completedGoals: 2, pendingGoals: 1, progressPercentage: 67, canApplyFor: [],
    readyIn: '1 week', topActions: [], summary: 'Practice' };
  assert.deepEqual(await jobReadinessAgent(1), expected);
  expected = { role: 'Developer', difficulty: 'Junior', totalQuestions: 5, focusAreas: [],
    estimatedTime: '20 minutes', questions: Array.from({ length: 5 }, (_, i) =>
      ({ id: i + 1, type: 'technical', question: 'What is HTTP?', topic: 'Web' })) };
  assert.deepEqual(await interview.generateInterviewQuestions(1), expected);
  expected = { score: 8, grade: 'Good', strengths: [], improvements: [], modelAnswer: 'HTTP', feedback: 'Good' };
  assert.deepEqual(await interview.evaluateAnswer('Topic?', 'Web', 'Developer'), expected);
  expected = { overallScore: 80, grade: 'Good', strongAreas: [], weakAreas: [],
    topRecommendations: [], readyToInterview: true, summary: 'Good' };
  assert.deepEqual(await interview.generateInterviewSummary(['Topic?'], ['Web']), expected);
  expected = { skills: [], missingSkills: [], experience: 'Junior', strengths: [], weaknesses: [], recommendations: [] };
  assert.deepEqual(await analyzeResume('Resume text'), expected);
  expected = { title: 'Study', goal: 'Build', duration: 1,
    weeks: [{ weekNumber: 1, theme: 'Web', resources: [], goals: ['HTTP'] }] };
  assert.deepEqual(await generateRoadmap({}, {}), expected);
  assert.equal(count, 8);
});
