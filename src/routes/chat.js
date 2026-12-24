const router = require('express').Router();
const prisma = require('../lib/prisma');
const { requireAuth } = require('../middleware/auth');
const { chatReply } = require('../lib/ai');
const { nonEmptyString } = require('../lib/validation');
const { rateLimit } = require('../middleware/security');
const aiLimit = rateLimit({ max: 15, windowMs: 60000, key: req => req.userId });

const HISTORY_WINDOW = 20;

router.get('/chat/history', requireAuth, async (req, res) => {
  const messages = await prisma.chatMessage.findMany({
    where: { userId: req.userId },
    orderBy: { createdAt: 'asc' },
  });
  res.json(messages);
});

router.post('/chat/message', requireAuth, aiLimit, async (req, res) => {
  const { content } = req.body || {};
  if (!nonEmptyString(content, 10000)) return res.status(400).json({ error: 'content is required' });



  // MCP flow: only fetch history — AI will call MCP tools itself for profile/roadmap
  const history = await prisma.chatMessage.findMany({
    where: { userId: req.userId },
    orderBy: { createdAt: 'desc' },
    take: HISTORY_WINDOW - 1,
  });

  let reply, provider;
  try {
    ({ reply, provider } = await chatReply(req.userId, [...history.reverse(), { role: 'user', content }]));
    if (!nonEmptyString(reply, 100000)) throw new Error('Empty or invalid AI reply');
  } catch (err) {
    console.error('AI chat failed:', err.message);
    return res.status(503).json({ error: 'AI is currently unavailable. Please try again later.' });
  }

  const [, assistantMessage] = await prisma.$transaction([
    prisma.chatMessage.create({ data: { userId: req.userId, role: 'user', content } }),
    prisma.chatMessage.create({ data: { userId: req.userId, role: 'assistant', content: reply } }),
  ]);

  res.json({ ...assistantMessage, provider });
});

router.delete('/chat/history', requireAuth, async (req, res) => {
  await prisma.chatMessage.deleteMany({ where: { userId: req.userId } });
  res.json({ message: 'Chat history cleared' });
});

module.exports = router;
