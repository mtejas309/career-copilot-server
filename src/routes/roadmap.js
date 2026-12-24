const router = require('express').Router();
const { requireAuth } = require('../middleware/auth');
const { userLimit } = require('../middleware/security');
const { action, check } = require('../lib/http');
const { positiveId } = require('../lib/validation');
const plans = require('../repositories/roadmap');
const { generate } = require('../services/roadmap');

router.get('/roadmap', requireAuth, action(async req => {
  const roadmap = await plans.latest(req.userId);
  check(roadmap, 404, 'No roadmap found');
  return roadmap;
}));

router.post('/roadmap/generate', requireAuth, userLimit(10), action(req => generate(req.userId), 201));

router.patch('/roadmap/goals/:id', requireAuth, action(async req => {
  const id = positiveId(req.params.id);
  const completed = req.body?.completed;
  check(id && typeof completed === 'boolean', 400, 'Valid goal ID and completed boolean required');
  const goal = await plans.setGoal(req.userId, id, completed);
  check(goal, 404, 'Goal not found');
  return goal;
}));

module.exports = router;
