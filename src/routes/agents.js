const router = require('express').Router();
const { requireAuth } = require('../middleware/auth');
const { nonEmptyString, interviewPairs } = require('../lib/validation');
const { userLimit } = require('../middleware/security');
const { action, check, HttpError } = require('../lib/http');
const { jobReadinessAgent } = require('../../mcp/agents/jobReadinessAgent');
const { dailyStudyPlanAgent } = require('../../mcp/agents/dailyStudyPlanAgent');
const { generateInterviewQuestions, evaluateAnswer, generateInterviewSummary } = require('../../mcp/agents/mockInterviewAgent');
const { careerPathAgent } = require('../../mcp/agents/careerPathAgent');

const routerAI = require('../lib/modelRouter');
const aiLimit = userLimit(20);

function agent(run, args = req => [req.userId]) {
  return [requireAuth, aiLimit, action(async req => {
    const values = args(req);
    const unavailable = 'Agent unavailable. Please try again later.';
    check(routerAI.status().chatEnabled, 503, unavailable);
    try { return await run(...values); }
    catch { throw new HttpError(503, unavailable); }
  })];
}

router.get('/providers', requireAuth, action(() => routerAI.status()));
router.get('/job-readiness', agent(jobReadinessAgent));
router.get('/daily-plan', agent(dailyStudyPlanAgent));
router.get('/career-path', agent(careerPathAgent));
router.post('/interview/start', agent(generateInterviewQuestions));

router.post('/interview/evaluate', agent(evaluateAnswer, req => {
  const { question, answer, role } = req.body || {};
  check(nonEmptyString(question, 4000) && nonEmptyString(answer, 10000) &&
    (role === undefined || nonEmptyString(role, 200)), 400, 'question and answer are required');
  return [question, answer, role || 'Software Developer'];
}));

router.post('/interview/summary', agent(async (questions, answers, userId, role, save) => {
  const result = await generateInterviewSummary(questions, answers);
  if (save) await require('../lib/prisma').interviewRecord.create({
    data: { userId, role, score: Math.round(result.overallScore), result },
  });
  return result;
}, req => {
  const { questions, answers } = req.body || {};
  check(interviewPairs(questions, answers), 400, 'questions and answers arrays required with equal length');
  const { role = 'Mock interview', save = false } = req.body;
  check(typeof save === 'boolean' && nonEmptyString(role, 200) && !role.includes('\0'), 400, 'Invalid history options');
  return [questions, answers, req.userId, role, save];
}));


const runs = require('../agents/orchestrator');
router.post('/runs', requireAuth, aiLimit, action(req => runs.start(req.userId, req.body), 202));
router.get('/runs', requireAuth, action(req => runs.list(req.userId)));
router.get('/runs/:id', requireAuth, action(req => runs.get(req.userId, req.params.id)));
router.post('/runs/:id/retry', requireAuth, aiLimit, action(req => runs.retry(req.userId, req.params.id), 202));

module.exports = router;
