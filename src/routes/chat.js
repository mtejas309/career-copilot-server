const { pagination } = require('../lib/pagination');
const router = require('express').Router();
const { requireAuth } = require('../middleware/auth');
const { action, check } = require('../lib/http');
const { nonEmptyString } = require('../lib/validation');
const { userLimit } = require('../middleware/security');
const chat = require('../repositories/chat');
const { send } = require('../services/chat');

router.get('/chat/history', requireAuth, action(req => chat.history(req.userId, pagination(req.query))));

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
