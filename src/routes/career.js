const router = require('express').Router();
const { z } = require('zod');
const db = require('../lib/prisma');
const { requireAuth } = require('../middleware/auth');
const { userLimit } = require('../middleware/security');
const { action, check, HttpError } = require('../lib/http');
const { positiveId } = require('../lib/validation');
const career = require('../services/career');
const { dailyStudyPlanAgent } = require('../../mcp/agents/dailyStudyPlanAgent');

const text = n => z.string().trim().min(1).max(n).refine(s => s.isWellFormed() && !s.includes('\0'));
const stage = z.enum(['Saved', 'Applied', 'Interview', 'Offer', 'Rejected']);
const limit = userLimit(20);
function input(req, fields) {
  const result = z.strictObject(fields).safeParse(req.body);
  check(result.success, 400, 'Invalid career request');
  return result.data;
}
function owned(req) {
  const id = positiveId(req.params.id);
  check(id, 400, 'Invalid ID');
  return { userId: req.userId, id };
}
function found(value) {
  check(value, 404, 'Record not found');
  return value;
}
router.use(requireAuth);

router.get('/analytics', action(req => career.analytics(req.userId)));
router.post('/search', limit, action(req => {
  const { query, location } = input(req, { query: text(150), location: z.string().trim().max(150).default('') });
  return career.search(query, location);
}));

for (const [path, table, take] of [
  ['applications', 'application', undefined], ['matches', 'resumeMatch', 20],
  ['interviews', 'interviewRecord', 50], ['plans', 'studyPlan', 30],
]) {
  router.get('/' + path, action(req => db[table].findMany({
    where: { userId: req.userId }, orderBy: table === 'studyPlan' ? { day: 'desc' } : { id: 'desc' }, take,
  })));
  router.delete('/' + path + '/:id', action(async req => {
    found((await db[table].deleteMany({ where: owned(req) })).count);
    return { message: 'Deleted' };
  }));
}

router.post('/applications', action(req => {
  const data = input(req, { role: text(200), company: text(150), stage: stage.optional(),
    url: z.url().max(2048).regex(career.jobUrl).optional() });
  return db.application.create({ data: { ...data, userId: req.userId } });
}, 201));
router.patch('/applications/:id', action(async req => {
  const data = input(req, { stage });
  return found((await db.application.updateManyAndReturn({ where: owned(req), data }))[0]);
}));

router.post('/matches', limit, action(async req => {
  const { title, description, resume, skills } = input(req, {
    title: text(150), description: text(30000), resume: text(50000).optional(),
    skills: z.array(text(80)).max(60).default([]),
  });
  const raw = resume || (await require('../repositories/resumes').latest(req.userId))?.rawText;
  check(raw, 409, 'Upload or paste a resume first');
  const report = career.match(raw.slice(0, 50000), description, skills);
  return db.resumeMatch.create({ data: { userId: req.userId, title, report } });
}, 201));

router.post('/plans', limit, action(async req => {
  const { day } = input(req, { day: z.iso.date() });
  check(Math.abs(Date.parse(day) - Date.now()) < 40 * 3600000, 400, 'Use the current date');
  const userId = req.userId;
  const where = { userId_day: { userId, day } };
  const existing = await db.studyPlan.findUnique({ where });
  if (existing) return existing;
  let plan;
  try { plan = await dailyStudyPlanAgent(userId); }
  catch { throw new HttpError(503, 'Plan generation unavailable'); }
  return db.studyPlan.upsert({ where, update: { day }, create: { day, userId, plan: { ...plan, date: day } } });
}));
router.patch('/plans/:id', action(async req => {
  const where = owned(req);
  const item = found(await db.studyPlan.findFirst({ where }));
  const data = input(req, {
    completed: z.array(z.int().min(0).max(item.plan.blocks.length - 1)).max(item.plan.blocks.length).optional(),
    reminder: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable().optional(),
  });
  check(Object.keys(data).length && (!data.completed || new Set(data.completed).size === data.completed.length),
    400, 'Invalid plan update');
  return found((await db.studyPlan.updateManyAndReturn({ where, data }))[0]);
}));
module.exports = router;
