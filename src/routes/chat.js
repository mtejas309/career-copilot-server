const { pagination } = require('../lib/pagination');
const router = require('express').Router();
const { requireAuth } = require('../middleware/auth');
const { action, check } = require('../lib/http');
const { nonEmptyString, positiveId } = require('../lib/validation');
const { userLimit } = require('../middleware/security');
const chat = require('../repositories/chat');
const { send } = require('../services/chat');

router.get('/chat/history', requireAuth, action(req => {
  const { recent, before, page, limit } = req.query;
  if (recent === undefined && before === undefined) return chat.history(req.userId, pagination(req.query));
  const take = positiveId(recent);
  const cursor = before === undefined ? null : positiveId(before);
  check(page === undefined && limit === undefined && take && take <= 100 &&
    (before === undefined || cursor), 400, 'Use recent 1-100 with an optional positive before ID');
  return chat.windowBefore(req.userId, take, cursor);
}));

router.post('/chat/message', requireAuth, userLimit(15), action(req => {
  const content = req.body?.content;
  check(nonEmptyString(content, 10000), 400, 'content is required');
  return send(req.userId, content);
}));

router.delete('/chat/history', requireAuth, action(async req => {
  await chat.clear(req.userId);
  return { message: 'Chat history cleared' };
}));

module.exports = router;
